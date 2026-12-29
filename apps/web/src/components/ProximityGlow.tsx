import { useEffect } from "react";
import { useGlow } from "@/lib/glowPreference";

/* Proximity glow: boards light up as the light comes near, and it moves across them.
   With a mouse or trackpad the light is the pointer. A phone has no pointer to come near, so there the light is
   the finger while it touches, and otherwise a line across the screen: scrolling carries each board through it
   and sweeps the light from one side to the other.
   One set of listeners serves the whole platform. It only writes three custom properties per lit board;
   styles/proximityGlow.css draws the light. */

/** How far from the pointer or finger a board starts to light up. */
const REACH = 150;
/** Phones: the scroll light's height on the screen, its reach, and how long it waits after a finger lifts. */
const SCROLL_LINE = 0.46;
const SCROLL_REACH = 70;
const TOUCH_LINGER = 650;

const AREAS = ".lp-home, .au-page, .admin-portal, .customer-portal";
/** Places that keep their own look, and layers that open over the boards. */
const QUIET = ".customer-editor-portal, .published-site-scope, .cafe-preview-design, [data-template-renderer], [role='dialog'], [role='alertdialog'], [role='menu']";
/** Slim parts count at any height. */
const SLIM = ".lp-site-head, .lp-mcta, .lp-steps button, .lp-faq-list details, .lp-contact-list > *, .lp-type-options button, .portal-topbar, .portal-tabbar";
const BOARDS = [
  SLIM,
  ".lp-board", ".lp-tcard-inner", ".lp-stage", ".lp-btile", ".lp-plan", ".lp-price-state", ".lp-tc", ".lp-cta",
  ".au-panel", ".au-aside",
  ".portal-sidebar", "main .metric", "main .site-hero", "main .customer-portal-table-wrap", "main .engagement-card", "main .engagement-metrics article",
  "main .analytics-metric-card", "main .analytics-trend-card", "main .analytics-list-card",
  "main .bg-card:not(button, a, input, select, textarea, label, span, table, tr, td, .sticky)",
].join(", ");

type Light = { x: number; y: number; reach: number; sweep: boolean };

function findBoards(area: Element) {
  return [...area.querySelectorAll<HTMLElement>(BOARDS)].filter((board) =>
    // Only the outer board glows; panels inside it share its light. Small chips are not boards.
    !board.parentElement?.closest(BOARDS) && !board.closest(QUIET)
    && (board.matches(SLIM) ? board.offsetWidth > 0 : board.offsetWidth >= 140 && board.offsetHeight >= 56));
}

export function ProximityGlow() {
  const on = useGlow();
  useEffect(() => {
    if (!on) return;
    const hasPointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lit = new Set<HTMLElement>();
    let area: Element | null = null;
    let boards: HTMLElement[] = [];
    let foundAt = 0;
    /** The mouse, or the finger while it touches. */
    let pointer: { x: number; y: number; target: Element | null } | null = null;
    let frame = 0;

    const fade = (board: HTMLElement) => { board.style.setProperty("--glow-near", "0"); lit.delete(board); };

    const draw = () => {
      frame = 0;
      const light: Light | null = pointer ? { ...pointer, reach: REACH, sweep: false }
        : hasPointer ? null : { x: window.innerWidth / 2, y: window.innerHeight * SCROLL_LINE, reach: SCROLL_REACH, sweep: true };
      const target = pointer ? pointer.target : light && document.querySelector(AREAS);
      const nextArea = target?.closest(QUIET) ? null : target?.closest(AREAS) ?? null;
      if (!light || !nextArea) { [...lit].forEach(fade); return; }
      const now = performance.now();
      if (nextArea !== area || now - foundAt > 500) { area = nextArea; boards = findBoards(nextArea); foundAt = now; }
      // Read every position first, then write, so the page is laid out once per frame.
      const readings = boards.map((board) => {
        const box = board.getBoundingClientRect();
        // The scroll light is a full-width line, so only the height counts.
        const across = light.sweep ? 0 : Math.max(box.left - light.x, 0, light.x - box.right);
        const distance = Math.hypot(across, Math.max(box.top - light.y, 0, light.y - box.bottom));
        const near = Math.max(0, 1 - distance / light.reach);
        if (!near || !box.width || box.right <= 0 || box.left >= window.innerWidth) return { board, near: 0, left: 0, top: 0 };
        const scale = board.offsetWidth / box.width;
        const passed = Math.min(1, Math.max(0, (light.y - box.top) / box.height));
        const x = light.sweep ? box.left + box.width * (calm ? .5 : .12 + .76 * passed) : light.x;
        return { board, near, left: (x - box.left) * scale - board.clientLeft, top: (light.y - box.top) * scale - board.clientTop };
      });
      const prepare = readings.filter(({ board, near }) => near && board.dataset.glow === undefined)
        .map(({ board }) => [board, getComputedStyle(board).position === "static" ? "anchor" : ""] as const);
      prepare.forEach(([board, glow]) => { board.dataset.glow = glow; });
      const seen = new Set<HTMLElement>();
      readings.forEach(({ board, near, left, top }) => {
        if (!near) return;
        seen.add(board);
        lit.add(board);
        board.style.setProperty("--glow-x", `${left.toFixed(1)}px`);
        board.style.setProperty("--glow-y", `${top.toFixed(1)}px`);
        board.style.setProperty("--glow-near", near.toFixed(3));
      });
      [...lit].forEach((board) => { if (!seen.has(board)) fade(board); });
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const release = () => { pointer = null; queue(); };
    const stop = new AbortController();
    const passive = { passive: true, signal: stop.signal } as const;
    let timer = 0;
    let settle = 0;
    let watcher: MutationObserver | undefined;

    if (hasPointer) {
      document.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        pointer = { x: event.clientX, y: event.clientY, target: event.target instanceof Element ? event.target : null };
        queue();
      }, passive);
      document.documentElement.addEventListener("pointerleave", release, passive);
      window.addEventListener("blur", release, passive);
      // Boards move under a still pointer while the page scrolls.
      window.addEventListener("scroll", () => { if (pointer) queue(); }, { ...passive, capture: true });
    } else {
      // Touch events, not pointer events: those stop as soon as the finger starts to scroll.
      const onTouch = (event: TouchEvent) => {
        const finger = event.touches[0];
        if (!finger) return;
        window.clearTimeout(timer);
        pointer = { x: finger.clientX, y: finger.clientY, target: event.target instanceof Element ? event.target : null };
        queue();
      };
      const onLift = () => { window.clearTimeout(timer); timer = window.setTimeout(release, TOUCH_LINGER); };
      document.addEventListener("touchstart", onTouch, passive);
      document.addEventListener("touchmove", onTouch, passive);
      document.addEventListener("touchend", onLift, passive);
      document.addEventListener("touchcancel", onLift, passive);
      window.addEventListener("scroll", queue, { ...passive, capture: true });
      window.addEventListener("resize", queue, passive);
      // A new page or freshly loaded content changes what is under the light without any scrolling.
      watcher = new MutationObserver(() => { window.clearTimeout(settle); settle = window.setTimeout(() => { foundAt = 0; queue(); }, 250); });
      watcher.observe(document.body, { childList: true, subtree: true });
      queue();
    }
    return () => {
      stop.abort();
      watcher?.disconnect();
      window.clearTimeout(settle);
      window.clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
      document.querySelectorAll<HTMLElement>("[data-glow]").forEach((board) => {
        delete board.dataset.glow;
        for (const key of ["--glow-x", "--glow-y", "--glow-near"]) board.style.removeProperty(key);
      });
    };
  }, [on]);
  return null;
}
