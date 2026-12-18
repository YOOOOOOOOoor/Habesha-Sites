import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StudioTourStep } from "./studioSkins";

/**
 * A short guided tour of the studio: a spotlight on one control and a card that explains it.
 * Keyboard: Escape closes, arrow keys move between steps. Focus moves to the card on each step.
 */
export function StudioTour({ steps, narrow, prepare, onClose, className }: { steps: StudioTourStep[]; narrow: boolean; prepare: (step: StudioTourStep) => void; onClose: () => void; className: string }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect>();
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  useEffect(() => { prepare(step); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const selector = narrow && step.mobileTarget ? step.mobileTarget : step.target;
      const element = document.querySelector<HTMLElement>(`.ts-studio ${selector}`);
      if (element) element.scrollIntoView({ block: "nearest", inline: "nearest" });
      setRect(element?.getBoundingClientRect());
    };
    // Wait for the section switch the step asked for to render.
    const timer = window.setTimeout(() => { frame = requestAnimationFrame(measure); }, 80);
    window.addEventListener("resize", measure);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(frame); window.removeEventListener("resize", measure); };
  }, [index, narrow, step]);
  useEffect(() => { cardRef.current?.focus(); }, [index]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight" && !last) setIndex((value) => value + 1);
      else if (event.key === "ArrowLeft" && index > 0) setIndex((value) => value - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, last, onClose]);
  const pad = 6;
  const cardWidth = Math.min(360, window.innerWidth - 24);
  let top = 16; let left = 12;
  if (rect) {
    const below = rect.bottom + 14; const above = rect.top - 14;
    const roomBelow = window.innerHeight - below;
    top = roomBelow > 240 ? below : Math.max(12, above - 240);
    left = Math.min(Math.max(12, rect.left), window.innerWidth - cardWidth - 12);
    if (rect.height > window.innerHeight * 0.6) { top = Math.max(12, Math.min(rect.top + 24, window.innerHeight - 280)); left = Math.min(Math.max(12, rect.left + 24), window.innerWidth - cardWidth - 12); }
  }
  return createPortal(<div className={`ts-tour ${className}`} role="dialog" aria-modal="true" aria-labelledby="ts-tour-title">
    {rect ? <div className="ts-tour-spot" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} /> : <div className="ts-tour-dim" />}
    <div className="ts-tour-card" ref={cardRef} tabIndex={-1} style={{ top, left, width: cardWidth }}>
      <p className="ts-tour-count">Step {index + 1} of {steps.length}</p>
      <h2 id="ts-tour-title">{step.title}</h2>
      <p>{step.body}</p>
      <div className="ts-tour-bar" aria-hidden="true"><i style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
      <footer>
        <button type="button" className="ts-tour-skip" onClick={onClose}>Skip tour</button>
        <span className="ts-gap" />
        {index > 0 && <button type="button" className="ts-btn" onClick={() => setIndex(index - 1)}>Back</button>}
        <button type="button" className="ts-btn ts-btn--primary" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? "Finish" : "Next"}</button>
      </footer>
    </div>
  </div>, document.body);
}
