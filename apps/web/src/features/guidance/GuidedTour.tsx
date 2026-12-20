import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { guidance } from "@/content/guidance";
import type { TourOutcome, TourStep } from "./editorTour";

/**
 * Coach marks over the real editor: a spotlight on one control and a card that explains it.
 * Escape skips, the arrow keys move between steps, Tab stays inside the card, and focus returns to
 * where it was when the tour closes. With no visible target the card sits in the middle of the screen.
 * `prefix` picks the class family: "ts" inherits a studio's skin, "gt" uses the portal's own look.
 */
export function GuidedTour({ steps, narrow, onClose, prefix = "gt", className = "", scope = "" }: {
  steps: TourStep[];
  narrow: boolean;
  onClose: (outcome: TourOutcome) => void;
  prefix?: "ts" | "gt";
  className?: string;
  /** A selector that every step target is looked up inside, such as ".ts-studio". */
  scope?: string;
}) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect>();
  const cardRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<Element | null>(null);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const t = guidance.tour;
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => { returnFocus.current = document.activeElement; return () => { (returnFocus.current as HTMLElement | null)?.focus?.(); }; }, []);
  useEffect(() => { step.prepare?.(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const element = findTarget(narrow && step.mobileTarget ? step.mobileTarget : step.target, scope);
      if (element) element.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduce ? "auto" : "smooth" });
      setRect(element?.getBoundingClientRect());
    };
    // Give a step's prepare() (switching section or view) a moment to render before measuring.
    const timer = window.setTimeout(() => { frame = requestAnimationFrame(measure); }, 90);
    window.addEventListener("resize", measure);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(frame); window.removeEventListener("resize", measure); };
  }, [index, narrow, step, scope, reduce]);
  useEffect(() => { cardRef.current?.focus(); }, [index]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose("skipped"); }
      else if (event.key === "ArrowRight" && !last) setIndex((value) => value + 1);
      else if (event.key === "ArrowLeft" && index > 0) setIndex((value) => value - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, last, onClose]);
  const trapTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusable = [...(cardRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const first = focusable[0]; const lastButton = focusable.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) { event.preventDefault(); lastButton?.focus(); }
    else if (!event.shiftKey && document.activeElement === lastButton) { event.preventDefault(); first?.focus(); }
  };

  const pad = 6;
  const cardWidth = Math.min(360, window.innerWidth - 24);
  const cardHeight = 250;
  let top = Math.max(12, (window.innerHeight - cardHeight) / 2); let left = Math.max(12, (window.innerWidth - cardWidth) / 2);
  if (rect) {
    const below = rect.bottom + 14;
    top = window.innerHeight - below > cardHeight ? below : Math.max(12, rect.top - 14 - cardHeight);
    left = Math.min(Math.max(12, rect.left), window.innerWidth - cardWidth - 12);
    if (rect.height > window.innerHeight * 0.6) { top = Math.max(12, Math.min(rect.top + 24, window.innerHeight - cardHeight - 30)); left = Math.min(Math.max(12, rect.left + 24), window.innerWidth - cardWidth - 12); }
  }
  const p = prefix;
  return createPortal(<div className={`${p}-tour ${className}`} role="dialog" aria-modal="true" aria-label={t.dialogLabel} aria-describedby={`${p}-tour-body`}>
    {rect ? <div className={`${p}-tour-spot`} style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} /> : <div className={`${p}-tour-dim`} />}
    <div className={`${p}-tour-card`} onKeyDown={trapTab} ref={cardRef} tabIndex={-1} style={{ top, left, width: cardWidth }}>
      <p className={`${p}-tour-count`} aria-live="polite">{t.stepOf(index + 1, steps.length)}</p>
      <h2 id={`${p}-tour-title`}>{step.title}</h2>
      <p id={`${p}-tour-body`}>{step.body}</p>
      <div className={`${p}-tour-bar`} aria-hidden="true"><i style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
      <footer>
        <button type="button" className={`${p}-tour-skip`} onClick={() => onClose("skipped")}>{t.skip}</button>
        <span className={`${p}-gap`} />
        {index > 0 && <button type="button" className={`${p}-btn`} onClick={() => setIndex(index - 1)}>{t.back}</button>}
        <button type="button" className={`${p}-btn ${p}-btn--primary`} onClick={() => (last ? onClose("completed") : setIndex(index + 1))}>{last ? t.finish : t.next}</button>
      </footer>
    </div>
  </div>, document.body);
}

/** The first visible element among "a || b || c" alternatives, inside `scope`. */
function findTarget(selectors: string, scope: string): HTMLElement | undefined {
  for (const selector of selectors.split("||").map((part) => part.trim()).filter(Boolean)) {
    const element = document.querySelector<HTMLElement>(scope ? `${scope} ${selector}` : selector);
    if (element && element.getClientRects().length > 0 && element.getBoundingClientRect().width > 0) return element;
  }
  return undefined;
}
