import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { InteractiveTourStep } from "@/features/guidance/GuidedTour";
import { isSlow, staysSlow } from "@/lib/frameRate";
import { setGlow, useGlow } from "@/lib/glowPreference";

/* When this device draws the page slowly, a short guide shows where to turn the moving light off.
   It opens once; whatever the visitor chooses, it does not come back on this device. */
const GuidedTour = lazy(() => import("@/features/guidance/GuidedTour").then((module) => ({ default: module.GuidedTour })));

const STORAGE_KEY = "habesha-glow-guide";
const SWITCH = "[data-glow-switch]";
/** Never over an editor, an open window or another guide. */
const BUSY = ".customer-editor-portal, [role='dialog'], [role='alertdialog'], .gt-tour, .ts-tour";
/** Pages are allowed to be slow while they load. */
const SETTLE = 3000;
/** Frames are only timed while the page is moving, and shortly after. */
const ACTIVE_FOR = 500;
/** A longer gap is a hidden tab or a page change, not a slow frame. */
const BREAK = 1000;

const alreadyAsked = () => { try { return localStorage.getItem(STORAGE_KEY) !== null; } catch { return true; } };
const remember = () => { try { localStorage.setItem(STORAGE_KEY, "seen"); } catch { /* Preference storage may be unavailable. */ } };

function canInterrupt() {
  if (document.hidden || document.querySelector(BUSY)) return false;
  if (document.activeElement?.matches("input, textarea, select, [contenteditable='true']")) return false;
  return [...document.querySelectorAll<HTMLElement>(SWITCH)].some((button) => button.offsetWidth > 0);
}

export function GlowLagGuide() {
  const glowOn = useGlow();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!glowOn || open || alreadyAsked()) return;
    let frame = 0;
    let last = 0;
    let activeUntil = 0;
    let sample: number[] = [];
    let sampled = 0;
    const seconds: boolean[] = [];
    const startAt = performance.now() + SETTLE;
    const stop = new AbortController();

    const tick = (now: number) => {
      const gap = now - last;
      if (last && gap < BREAK) { sample.push(gap); sampled += gap; }
      last = now;
      if (sampled >= 1000) {
        seconds.push(isSlow(sample));
        if (seconds.length > 6) seconds.shift();
        sample = []; sampled = 0;
        if (staysSlow(seconds) && canInterrupt()) { frame = 0; remember(); setIndex(0); setOpen(true); return; }
      }
      if (now < activeUntil) frame = requestAnimationFrame(tick);
      else { frame = 0; last = 0; }
    };
    const onMove = () => {
      const now = performance.now();
      if (now < startAt) return;
      activeUntil = now + ACTIVE_FOR;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const options = { passive: true, signal: stop.signal } as const;
    for (const name of ["pointermove", "touchmove"] as const) document.addEventListener(name, onMove, options);
    window.addEventListener("scroll", onMove, { ...options, capture: true });
    return () => { stop.abort(); if (frame) cancelAnimationFrame(frame); };
  }, [glowOn, open]);

  const close = useCallback(() => setOpen(false), []);
  const steps = useMemo<InteractiveTourStep[]>(() => [
    { id: "slow", target: "[data-glow-guide-intro]", title: "This page is running slowly", body: "Your device is having trouble keeping up. The moving glow behind the boards uses extra power. Turning it off can make everything smoother.", nextLabel: "Show me how" },
    { id: "switch", pinned: true, target: SWITCH, title: "Turn the glow off here", body: "Press this light button, or let us do it for you.", nextLabel: "Turn it off", onNext: () => setGlow(false) },
    { id: "done", pinned: true, target: SWITCH, title: "The glow is off", body: "Pages should move more smoothly now. Want it back? Press the same button any time.", nextLabel: "Got it", onBack: () => { setGlow(true); setIndex(1); } },
  ], []);
  // Pressing the real button on the page does the step as well.
  useEffect(() => { if (open && !glowOn) setIndex(2); }, [glowOn, open]);

  if (!open) return null;
  return <Suspense fallback={null}>
    <GuidedTour className="gt-glow-guide" closeLabel={index === 2 ? "Close" : "Keep the glow"} countLabel={(step, total) => `${step} of ${total}`} index={index} interactive label="Slow page guide" narrow={window.innerWidth < 768} onClose={close} onIndexChange={setIndex} steps={steps}/>
  </Suspense>;
}
