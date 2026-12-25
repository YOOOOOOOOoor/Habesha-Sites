import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { guidance } from "@/content/guidance";
import type { TourOutcome, TourStep } from "./editorTour";

/** What a step of an interactive tour (the creation wizard's) can add to the editor tour's plain steps. */
export type InteractiveTourStep = TourStep & {
  /** Extra controls in the bubble, such as suggestion chips or example sentences. */
  content?: ReactNode;
  /** false until the highlighted field is done; Next then explains what is missing instead of moving on. */
  canAdvance?: boolean;
  /** Said (with a gentle shake) when the customer tries to move on before the field is done. */
  blockedMessage?: string;
  nextLabel?: string;
  /** No Next button: the highlighted control itself (Begin setup, Create) is the way forward. */
  hideNext?: boolean;
  /** A second forward button, such as "Skip" on optional fields. */
  skip?: { label: string; onClick: () => void };
  /** Replaces moving to the next step, e.g. to change the wizard's page first. */
  /** The target stays in a fixed bar, so there is nothing to scroll into view. */
  pinned?: boolean;
  onNext?: () => void;
  onBack?: () => void;
};

type Rect = { top: number; left: number; width: number; height: number };
type Placement = { top: number; left: number; maxHeight?: number; arrow?: { side: "top" | "bottom"; x: number } | { side: "left"; y: number } };
/** The wizard's preferences: beside the field on wide screens, else above it, so the next field stays uncovered. */
export type PlacementPreference = { side?: boolean; aboveFirst?: boolean };
/** The bubble's width when it sits beside the highlighted field. */
export const SIDE_CARD_WIDTH = 330;

/** The padding between the highlighted element and the edge of its cut-out. */
export const SPOT_PADDING = 8;
const GAP = 14; // between the cut-out and the bubble (room for the arrow)
const MARGIN = 12; // from the screen edges

/** The visible part of the screen (it shrinks when a phone's keyboard opens). */
function visibleArea() {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  return { top: vv?.offsetTop ?? 0, left: vv?.offsetLeft ?? 0, width: vv?.width ?? window.innerWidth, height: vv?.height ?? window.innerHeight };
}

/**
 * Where the bubble goes: below the cut-out if it fits, else above, never off-screen and never over the
 * highlighted element. A target taller than half the screen (a list of designs) gets the bubble along the
 * bottom edge (top edge if the focused field is down there); if neither side fits (a phone keyboard is
 * open), the roomier side scrolls inside.
 */
export function placeBubble(spot: Rect | undefined, card: { width: number; height: number }, area: { top: number; left: number; width: number; height: number }, focus?: Rect, prefer: PlacementPreference = {}): Placement {
  const centeredLeft = area.left + Math.max(MARGIN, (area.width - card.width) / 2);
  if (!spot) return { top: area.top + Math.max(MARGIN, (area.height - card.height) / 2), left: centeredLeft };
  const besideRight = sideRoom(spot, area) >= card.width;
  if (prefer.side && besideRight && card.height <= area.height - 2 * MARGIN) {
    // Beside the field, level with its top (kept on screen): nothing in the form is covered.
    const anchor = focus && spot.height > area.height * 0.5 ? focus : spot;
    const top = Math.min(Math.max(area.top + MARGIN, anchor.top), area.top + area.height - card.height - MARGIN);
    const y = Math.min(Math.max(22, Math.min(anchor.top + 28, anchor.top + anchor.height / 2) - top), card.height - 22);
    return { top, left: spot.left + spot.width + GAP, arrow: { side: "left", y } };
  }
  const left = Math.min(Math.max(area.left + MARGIN, spot.left + spot.width / 2 - card.width / 2), area.left + area.width - card.width - MARGIN);
  const arrowX = Math.min(Math.max(22, spot.left + spot.width / 2 - left), card.width - 22);
  const below = area.top + area.height - (spot.top + spot.height) - GAP - MARGIN;
  const above = spot.top - area.top - GAP - MARGIN;
  const placeAbove = { top: spot.top - GAP - card.height, left, arrow: { side: "bottom" as const, x: arrowX } };
  if (prefer.aboveFirst && card.height <= above) return placeAbove;
  if (card.height <= below) return { top: spot.top + spot.height + GAP, left, arrow: { side: "top", x: arrowX } };
  if (card.height <= above) return placeAbove;
  if (spot.height > area.height * 0.5) {
    // A tall area (a list of cards, a group of fields): dock along the bottom edge, or the top edge when the
    // field being typed into would be underneath, so the bubble never covers it.
    if (!focus) { const height = Math.min(card.height, area.height - 2 * MARGIN); return { top: area.top + area.height - height - MARGIN, left, maxHeight: area.height - 2 * MARGIN }; }
    const roomAbove = focus.top - area.top - 2 * MARGIN;
    const roomBelow = area.top + area.height - (focus.top + focus.height) - 2 * MARGIN;
    if (roomBelow >= roomAbove) { const maxHeight = Math.max(96, roomBelow); return { top: area.top + area.height - Math.min(card.height, maxHeight) - MARGIN, left, maxHeight }; }
    return { top: area.top + MARGIN, left, maxHeight: Math.max(96, roomAbove) };
  }
  if (below >= above) return { top: spot.top + spot.height + GAP, left, maxHeight: Math.max(120, below), arrow: { side: "top", x: arrowX } };
  const maxHeight = Math.max(120, above);
  return { top: spot.top - GAP - Math.min(card.height, maxHeight), left, maxHeight, arrow: { side: "bottom", x: arrowX } };
}

/** Free width to the right of the cut-out for a bubble, after the gap and the screen margin. */
export function sideRoom(spot: Rect, area: { left: number; width: number }) {
  return area.left + area.width - (spot.left + spot.width) - GAP - MARGIN;
}

/**
 * Coach marks over the real page: the page is dimmed except for a cut-out around one element, and a
 * bubble with an arrow explains it. The editor tour and the creation wizard's guide both use it.
 *
 * - Plain (editor tour): the page can't be clicked; Next/Back/arrow keys move, Escape skips, Tab stays
 *   in the bubble, and focus returns to where it was when the tour closes.
 * - `interactive` (wizard): the cut-out can be used (typed into, clicked), the rest can't. The step's own
 *   rules decide when Next works; Tab moves between the highlighted field and the bubble; Escape hides it.
 *
 * `prefix` picks the class family: "ts" inherits a studio's skin, "gt" uses the portal's own look.
 */
export function GuidedTour({ steps, narrow, onClose, prefix = "gt", className = "", scope = "", interactive = false, index: controlledIndex, onIndexChange, countLabel, showBar = true, closeLabel, label }: {
  steps: InteractiveTourStep[];
  narrow: boolean;
  onClose: (outcome: TourOutcome) => void;
  prefix?: "ts" | "gt";
  className?: string;
  /** A selector that every step target is looked up inside, such as ".ts-studio". */
  scope?: string;
  interactive?: boolean;
  /** For a tour whose position the page controls (the wizard's follows its pages). */
  index?: number;
  onIndexChange?: (index: number) => void;
  countLabel?: (step: number, total: number) => string;
  showBar?: boolean;
  closeLabel?: string;
  label?: string;
}) {
  const [ownIndex, setOwnIndex] = useState(0);
  const index = Math.min(controlledIndex ?? ownIndex, steps.length - 1);
  const setIndex = useCallback((next: number) => { if (onIndexChange) onIndexChange(next); else setOwnIndex(next); }, [onIndexChange]);
  const [rect, setRect] = useState<Rect>();
  /** The field being typed into, inside a tall highlighted area: the bubble keeps clear of it. */
  const [focusRect, setFocusRect] = useState<Rect>();
  const [cardSize, setCardSize] = useState({ width: 360, height: 240 });
  const [blocked, setBlocked] = useState(false);
  const [nudge, setNudge] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLElement | undefined>(undefined);
  const returnFocus = useRef<Element | null>(null);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const t = guidance.tour;
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const selector = narrow && step.mobileTarget ? step.mobileTarget : step.target;

  useEffect(() => { returnFocus.current = document.activeElement; return () => { (returnFocus.current as HTMLElement | null)?.focus?.(); }; }, []);
  useEffect(() => { step.prepare?.(); setBlocked(false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);
  useEffect(() => { if (step.canAdvance !== false) setBlocked(false); }, [step.canAdvance]);

  // Follow the target as the page scrolls, resizes, or a phone keyboard opens and closes.
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = findTarget(selector, scope);
        targetRef.current = element;
        const box = element?.getBoundingClientRect();
        setRect(box ? { top: box.top, left: box.left, width: box.width, height: box.height } : undefined);
        const active = document.activeElement as HTMLElement | null;
        const typing = interactive && element && active && element.contains(active) && active.matches("input:not([type=checkbox]):not([type=radio]),textarea,select") ? active.getBoundingClientRect() : undefined;
        setFocusRect(typing ? { top: typing.top, left: typing.left, width: typing.width, height: typing.height } : undefined);
        const card = cardRef.current;
        if (card) setCardSize((current) => (current.width === card.offsetWidth && current.height === card.scrollHeight ? current : { width: card.offsetWidth, height: card.scrollHeight }));
      });
    };
    // Give a step's prepare() (switching section, view or wizard page) a moment to render, then bring the target into view.
    const timer = window.setTimeout(() => {
      const element = findTarget(selector, scope);
      if (element && !step.pinned) scrollIntoViewFor(element, cardRef.current?.scrollHeight ?? 240, interactive, reduce, interactive && window.innerWidth >= 1024 && sideRoom(element.getBoundingClientRect(), visibleArea()) >= SIDE_CARD_WIDTH + SPOT_PADDING);
      measure();
    }, 90);
    // A phone keyboard opening shrinks the visible area: keep the field being typed in on screen (the page's
    // scroll lock blocks gestures, not this), leaving room for the bubble above or below it.
    const keepFieldVisible = () => {
      const active = document.activeElement as HTMLElement | null;
      const element = targetRef.current;
      if (interactive && element && active && element.contains(active) && active.matches("input,textarea,select")) {
        const box = active.getBoundingClientRect();
        const height = window.visualViewport?.height ?? window.innerHeight;
        if (box.top < 8 || box.bottom > height - 8) window.scrollBy({ top: box.top - Math.max(8, (height - box.height) / 2), behavior: "instant" as ScrollBehavior });
      }
      measure();
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined;
    observer?.observe(document.body);
    if (cardRef.current) observer?.observe(cardRef.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    window.visualViewport?.addEventListener("resize", keepFieldVisible);
    window.visualViewport?.addEventListener("scroll", measure);
    document.addEventListener("focusin", measure);
    document.addEventListener("focusout", measure);
    return () => {
      document.removeEventListener("focusin", measure); document.removeEventListener("focusout", measure);
      window.clearTimeout(timer); cancelAnimationFrame(frame); observer?.disconnect();
      window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true);
      window.visualViewport?.removeEventListener("resize", keepFieldVisible); window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, [index, selector, scope, reduce, interactive, step.pinned]);

  // The page stays put while a step is shown: wheel, touch and keyboard scrolling are blocked, except inside the
  // bubble and, for a highlighted area too tall to show beside the bubble, within that area's own extent.
  useEffect(() => {
    let userScrolled = 0;
    const tall = () => {
      const box = targetRef.current?.getBoundingClientRect();
      return Boolean(box && box.height + SPOT_PADDING * 2 > visibleArea().height - (cardRef.current?.offsetHeight ?? 0) - GAP - 2 * MARGIN);
    };
    const allowed = (node: EventTarget | null) => {
      if (!(node instanceof Node)) return false;
      if (cardRef.current?.contains(node)) return true;
      return Boolean(targetRef.current?.contains(node) && tall());
    };
    const onWheel = (event: WheelEvent) => { if (event.ctrlKey) return; if (allowed(event.target)) userScrolled = Date.now(); else event.preventDefault(); };
    const onTouch = (event: TouchEvent) => { if (event.touches.length > 1) return; if (allowed(event.target)) userScrolled = Date.now(); else event.preventDefault(); };
    const onKey = (event: KeyboardEvent) => {
      if (![" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      const active = document.activeElement;
      if (active && active !== document.body && (cardRef.current?.contains(active) || targetRef.current?.contains(active))) { userScrolled = Date.now(); return; }
      if (active instanceof HTMLElement && (active.isContentEditable || active.matches("input,textarea,select"))) return;
      event.preventDefault();
    };
    // Scrolling a tall area stops at its edges, so the highlighted area never leaves the screen.
    const onScroll = (event: Event) => {
      const element = targetRef.current;
      if (!element || Date.now() - userScrolled > 800 || !tall()) return;
      const area = visibleArea(); const box = element.getBoundingClientRect();
      const top = area.top + MARGIN + SPOT_PADDING;
      const bottom = area.top + area.height - (cardRef.current?.offsetHeight ?? 0) - GAP - MARGIN - SPOT_PADDING;
      const delta = box.top > top ? box.top - top : box.top + box.height < bottom ? box.top + box.height - bottom : 0;
      if (Math.abs(delta) < 1) return;
      const scroller = event.target === document || !(event.target instanceof HTMLElement) ? window : event.target;
      scroller.scrollBy({ top: delta, behavior: "auto" });
    };
    document.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("touchmove", onTouch, { passive: false });
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("wheel", onWheel); document.removeEventListener("touchmove", onTouch);
      document.removeEventListener("keydown", onKey); document.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  // Plain tours focus the bubble; interactive ones put the cursor in the field (not on phones, where the keyboard would cover the bubble).
  useEffect(() => {
    if (!interactive) { cardRef.current?.focus(); return; }
    const timer = window.setTimeout(() => {
      const field = !narrow ? firstFocusable(findTarget(selector, scope)) : undefined;
      (field ?? cardRef.current)?.focus({ preventScroll: true });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [index, interactive, narrow, selector, scope]);

  const goNext = useCallback(() => {
    if (step.canAdvance === false) { setBlocked(true); setNudge((value) => value + 1); return; }
    if (step.onNext) step.onNext();
    else if (last) onClose("completed");
    else setIndex(index + 1);
  }, [index, last, onClose, setIndex, step]);
  const goBack = useCallback(() => { if (step.onBack) step.onBack(); else if (index > 0) setIndex(index - 1); }, [index, setIndex, step]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose("skipped"); return; }
      if (event.key === "Tab" && interactive) { keepTabInside(event, targetRef.current, cardRef.current); return; }
      if (interactive) return; // arrow keys belong to the field being typed into
      if (event.key === "ArrowRight" && !last) setIndex(index + 1);
      else if (event.key === "ArrowLeft" && index > 0) setIndex(index - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, interactive, last, onClose, setIndex]);

  const trapTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (interactive || event.key !== "Tab") return;
    const focusable = [...(cardRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const first = focusable[0]; const lastButton = focusable.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) { event.preventDefault(); lastButton?.focus(); }
    else if (!event.shiftKey && document.activeElement === lastButton) { event.preventDefault(); first?.focus(); }
  };

  const area = typeof window !== "undefined" ? visibleArea() : { top: 0, left: 0, width: 1024, height: 768 };
  const spot = rect ? clampSpot({ top: rect.top - SPOT_PADDING, left: rect.left - SPOT_PADDING, width: rect.width + SPOT_PADDING * 2, height: rect.height + SPOT_PADDING * 2 }) : undefined;
  // The wizard's bubble sits beside the field on wide screens (when there is room), else above it.
  const sideFits = interactive && area.width >= 1024 && spot !== undefined && sideRoom(spot, area) >= SIDE_CARD_WIDTH;
  const cardWidth = sideFits ? SIDE_CARD_WIDTH : Math.min(interactive ? 380 : 360, area.width - 2 * MARGIN);
  const place = placeBubble(spot, { width: cardWidth, height: cardSize.height }, area, focusRect, interactive ? { side: sideFits, aboveFirst: true } : {});
  const p = prefix;
  const nudgeCard = () => { setNudge((value) => value + 1); cardRef.current?.focus({ preventScroll: true }); };
  const shade = (style: CSSProperties, key: string) => <div aria-hidden="true" className={`${p}-tour-shade ${key === "all" ? `${p}-tour-shade--full` : ""}`} key={key} onClick={interactive ? nudgeCard : undefined} style={style} />;
  const vw = "100vw"; const vh = "100vh";

  return createPortal(<div className={`${p}-tour ${interactive ? `${p}-tour--interactive` : ""} ${className}`} role="dialog" aria-modal={interactive ? "false" : "true"} aria-label={label ?? t.dialogLabel} aria-describedby={`${p}-tour-body`}>
    {spot ? <>
      {shade({ top: 0, left: 0, width: vw, height: Math.max(0, spot.top) }, "top")}
      {shade({ top: spot.top + spot.height, left: 0, width: vw, height: vh }, "bottom")}
      {shade({ top: spot.top, left: 0, width: Math.max(0, spot.left), height: spot.height }, "left")}
      {shade({ top: spot.top, left: spot.left + spot.width, width: vw, height: spot.height }, "right")}
      {!interactive && <div aria-hidden="true" className={`${p}-tour-block`} style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />}
      <div aria-hidden="true" className={`${p}-tour-spot`} data-blocked={blocked || undefined} key={`spot-${nudge}`} style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />
    </> : shade({ inset: 0 }, "all")}
    <div className={`${p}-tour-card`} data-nudge={nudge > 0 ? (nudge % 2 ? "a" : "b") : undefined} onKeyDown={trapTab} ref={cardRef} tabIndex={-1} style={{ top: place.top, left: place.left, width: cardWidth, maxHeight: place.maxHeight }}>
      <p className={`${p}-tour-count`}>{(countLabel ?? t.stepOf)(index + 1, steps.length)}</p>
      <h2 id={`${p}-tour-title`}>{step.title}</h2>
      <p id={`${p}-tour-body`}>{step.body}</p>
      {step.content}
      {blocked && step.blockedMessage && <p className={`${p}-tour-blocked`} role="alert">{step.blockedMessage}</p>}
      {showBar && <div className={`${p}-tour-bar`} aria-hidden="true"><i style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>}
      <footer>
        <button type="button" className={`${p}-tour-skip`} onClick={() => onClose("skipped")}>{closeLabel ?? t.skip}</button>
        <span className={`${p}-gap`} />
        {(index > 0 || step.onBack) && <button type="button" className={`${p}-btn`} onClick={goBack}>{t.back}</button>}
        {step.skip && <button type="button" className={`${p}-btn`} onClick={step.skip.onClick}>{step.skip.label}</button>}
        {!step.hideNext && <button type="button" aria-disabled={step.canAdvance === false || undefined} className={`${p}-btn ${p}-btn--primary`} onClick={goNext}>{step.nextLabel ?? (last ? t.finish : t.next)}</button>}
      </footer>
    </div>
    {place.arrow && <span aria-hidden="true" className={`${p}-tour-arrow`} data-side={place.arrow.side} style={place.arrow.side === "left" ? { left: place.left, top: place.top + place.arrow.y } : { left: place.left + place.arrow.x, top: place.arrow.side === "top" ? place.top : place.top + Math.min(cardSize.height, place.maxHeight ?? Infinity) }} />}
    {interactive && <p aria-live="polite" className="sr-only">{`${(countLabel ?? t.stepOf)(index + 1, steps.length)}. ${step.title}. ${step.body}`}</p>}
  </div>, document.body);
}

/** The cut-out stays on screen, so its edges (and the outline drawn on them) are always visible. */
function clampSpot(spot: Rect): Rect {
  const area = visibleArea();
  const top = Math.max(area.top + 2, spot.top);
  const bottom = Math.min(area.top + area.height - 2, spot.top + spot.height);
  const left = Math.max(2, spot.left);
  const right = Math.min(window.innerWidth - 2, spot.left + spot.width);
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** Scrolls the target into view with room for the bubble beside it; a tall target is brought to the top. */
function scrollIntoViewFor(element: HTMLElement, cardHeight: number, interactive: boolean, reduce: boolean, beside = false) {
  const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
  if (!interactive) { element.scrollIntoView({ block: "nearest", inline: "nearest", behavior }); return; }
  const area = visibleArea();
  const box = element.getBoundingClientRect();
  const top = box.top - area.top;
  if (beside) {
    // The bubble is beside the field: just keep the field (and the bubble level with it) on screen.
    const want = Math.min(Math.max(top, MARGIN + SPOT_PADDING), Math.max(MARGIN + SPOT_PADDING, area.height - Math.max(box.height, cardHeight) - MARGIN - SPOT_PADDING));
    if (Math.abs(top - want) > 4) window.scrollBy({ top: top - want, behavior });
    return;
  }
  const roomy = box.height + cardHeight + GAP + 2 * MARGIN + SPOT_PADDING * 2 <= area.height;
  // Room above the field for the bubble, so the next field below stays visible.
  const want = roomy ? Math.min(Math.max(top, cardHeight + GAP + MARGIN + SPOT_PADDING), area.height - box.height - MARGIN - SPOT_PADDING) : MARGIN + SPOT_PADDING;
  if (Math.abs(top - want) > 4) window.scrollBy({ top: top - want, behavior });
}

function firstFocusable(root: HTMLElement | undefined): HTMLElement | undefined {
  if (!root) return undefined;
  if (root.matches("input,textarea,button,select,a[href]")) return root;
  return root.querySelector<HTMLElement>("input:not([type=hidden]):not(:disabled),textarea:not(:disabled),[role=radio][aria-checked=true],button:not(:disabled),select,a[href]") ?? undefined;
}

/** In an interactive tour, Tab cycles through the highlighted area and the bubble only. */
function keepTabInside(event: KeyboardEvent, target: HTMLElement | undefined, card: HTMLElement | null) {
  const selector = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const inTarget = target ? [...(target.matches(selector) ? [target] : []), ...target.querySelectorAll<HTMLElement>(selector)] : [];
  const items = [...inTarget, ...(card ? [...card.querySelectorAll<HTMLElement>(selector)] : [])].filter((element) => element.getClientRects().length > 0);
  if (items.length === 0) return;
  const position = items.indexOf(document.activeElement as HTMLElement);
  event.preventDefault();
  const next = position === -1 ? (event.shiftKey ? items.at(-1) : items[0]) : items[(position + (event.shiftKey ? -1 : 1) + items.length) % items.length];
  next?.focus();
}

/** The first visible element among "a || b || c" alternatives, inside `scope`. */
function findTarget(selectors: string, scope: string): HTMLElement | undefined {
  for (const selector of selectors.split("||").map((part) => part.trim()).filter(Boolean)) {
    const element = document.querySelector<HTMLElement>(scope ? `${scope} ${selector}` : selector);
    if (element && element.getClientRects().length > 0 && element.getBoundingClientRect().width > 0) return element;
  }
  return undefined;
}
