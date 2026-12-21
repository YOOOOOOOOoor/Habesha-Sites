import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Wheel events closer together than this belong to one gesture (trackpad inertia included). */
const GESTURE_GAP_MS = 180;
/** A touch swipe this long moves one step. */
const SWIPE_PX = 36;

function isTypingOrControl(target: EventTarget | null, includeControls: boolean) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName)) return true;
  return includeControls && Boolean(target.closest("button, a[href], summary, [role=button]"));
}
const insideDialog = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest("[role=dialog], [aria-modal=true]"));

/**
 * "How it works" steps: while the section is pinned, one wheel or trackpad gesture, one swipe or one
 * arrow/Page/Space key moves exactly one step, and the page scrolls to that step's position so the
 * scrollbar stays truthful. Going forward from the last step, or back from the first, is left to the
 * browser, so the page carries on normally and nothing is trapped. Other scrolling (scrollbar, links,
 * Home/End) follows along and settles on the nearest step. With reduced motion the scroll is instant.
 */
export function useStorySteps(sectionRef: RefObject<HTMLElement | null>, count: number): [number, (index: number) => void] {
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  const goToRef = useRef<(index: number) => void>(() => undefined);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || count < 2) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const show = (index: number) => { if (stepRef.current !== index) { stepRef.current = index; setStep(index); } };
    const top = () => section.getBoundingClientRect().top + window.scrollY;
    const slice = () => Math.max(1, (section.offsetHeight - window.innerHeight) / (count - 1));
    const positionFor = (index: number) => Math.round(top() + slice() * index);
    const pinned = () => { const bounds = section.getBoundingClientRect(); return bounds.top <= 2 && bounds.bottom >= window.innerHeight - 2; };
    const nearest = () => clamp(Math.round((window.scrollY - top()) / slice()), 0, count - 1);
    let movingUntil = 0;
    const goTo = (index: number) => {
      show(index);
      movingUntil = performance.now() + (reduce.matches ? 50 : 750);
      window.scrollTo({ top: positionFor(index), behavior: reduce.matches ? "auto" : "smooth" });
    };
    goToRef.current = (index: number) => goTo(clamp(index, 0, count - 1));

    let gesture = false, gestureTimer = 0, lastWheel = 0, lastWheelHandled = false;
    const holdGesture = () => { window.clearTimeout(gestureTimer); gestureTimer = window.setTimeout(() => { gesture = false; }, GESTURE_GAP_MS); };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX) || insideDialog(event.target)) return;
      const now = performance.now();
      const sameGesture = now - lastWheel < GESTURE_GAP_MS;
      lastWheel = now;
      const direction = Math.sign(event.deltaY);
      if (!direction || !pinned()) { lastWheelHandled = false; return; }
      if (gesture) { event.preventDefault(); holdGesture(); return; }
      // A free scroll that has just run into the section settles on the nearest step instead of skipping one.
      if (sameGesture && !lastWheelHandled) { event.preventDefault(); gesture = true; lastWheelHandled = true; holdGesture(); goTo(nearest()); return; }
      const next = stepRef.current + direction;
      if (next < 0 || next >= count) { lastWheelHandled = false; return; }
      event.preventDefault(); gesture = true; lastWheelHandled = true; holdGesture(); goTo(next);
    };

    let startY = 0, touchPinned = false, decision: 0 | 1 | -1 = 0;
    const onTouchStart = (event: TouchEvent) => { startY = event.touches[0]?.clientY ?? 0; touchPinned = event.touches.length === 1 && pinned() && !insideDialog(event.target); decision = 0; };
    const onTouchMove = (event: TouchEvent) => {
      if (!touchPinned || event.touches.length !== 1) return;
      const dy = startY - event.touches[0]!.clientY;
      if (!decision && Math.abs(dy) > 6) { const next = stepRef.current + Math.sign(dy); decision = next < 0 || next >= count ? -1 : 1; }
      if (decision === 1 && event.cancelable) event.preventDefault();
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (!touchPinned || decision !== 1) return;
      const dy = startY - (event.changedTouches[0]?.clientY ?? startY);
      goTo(Math.abs(dy) >= SWIPE_PX ? clamp(stepRef.current + Math.sign(dy), 0, count - 1) : stepRef.current);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || insideDialog(event.target) || !pinned()) return;
      const space = event.key === " ";
      if (isTypingOrControl(event.target, space)) return;
      const direction = event.key === "ArrowDown" || event.key === "PageDown" || (space && !event.shiftKey) ? 1
        : event.key === "ArrowUp" || event.key === "PageUp" || (space && event.shiftKey) ? -1 : 0;
      const next = stepRef.current + direction;
      if (!direction || next < 0 || next >= count) return;
      event.preventDefault();
      goTo(next);
    };

    // Scroll work runs at most once per frame (the layout reads happen in requestAnimationFrame, not per event).
    let settleTimer = 0, scrollFrame = 0;
    const onScroll = () => { if (!scrollFrame) scrollFrame = window.requestAnimationFrame(onScrollFrame); };
    const onScrollFrame = () => {
      scrollFrame = 0;
      if (performance.now() > movingUntil && pinned()) show(nearest());
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (gesture || performance.now() < movingUntil || !pinned()) return;
        const index = nearest();
        if (Math.abs(window.scrollY - positionFor(index)) > 2) goTo(index);
      }, 160);
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    if (pinned()) show(nearest());
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.clearTimeout(gestureTimer);
      window.clearTimeout(settleTimer);
      if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
      goToRef.current = () => undefined;
    };
  }, [sectionRef, count]);

  const goTo = useCallback((index: number) => goToRef.current(index), []);
  return [step, goTo];
}
