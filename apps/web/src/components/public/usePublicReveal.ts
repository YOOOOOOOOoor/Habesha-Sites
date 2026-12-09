import { useEffect, useRef, type RefObject } from "react";

export type PublicRevealAnimation = "fade-in" | "fade-up" | "fade-down" | "scale-in" | "stagger";

export interface UsePublicRevealOptions {
  /** Reveal once when true; otherwise replay each time the element re-enters. */
  once?: boolean;
  /** Delay in milliseconds. Stagger animations set per-child delays in CSS. */
  delay?: number;
  threshold?: number;
  rootMargin?: string;
  animation?: PublicRevealAnimation;
}

/**
 * Progressive-enhancement reveal for content in `.public-marketing`.
 * Without JavaScript, IntersectionObserver, or motion preference support,
 * the element stays visible and no reveal state is applied.
 */
export function usePublicReveal<T extends HTMLElement = HTMLElement>(
  options: UsePublicRevealOptions = {},
): RefObject<T | null> {
  const {
    once = true,
    delay = 0,
    threshold = 0.12,
    rootMargin = "0px 0px -32px 0px",
    animation = "fade-up",
  } = options;
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof window === "undefined") return;

    const supportsReducedMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (supportsReducedMotion || !("IntersectionObserver" in window)) return;

    let hasRevealed = false;
    const revealThreshold = Number.isFinite(threshold)
      ? Math.min(1, Math.max(0, threshold))
      : 0.12;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target !== element) continue;
        if (entry.isIntersecting && entry.intersectionRatio >= revealThreshold) {
          if (once && hasRevealed) continue;
          hasRevealed = true;
          element.dataset.publicRevealState = "visible";
          if (once) observer.unobserve(element);
        } else if (!once) {
          element.dataset.publicRevealState = "pending";
        }
      }
    }, {
      threshold: revealThreshold,
      rootMargin,
    });

    const animationClass = `public-animate-${animation}`;
    const revealDelay = Number.isFinite(delay) ? Math.max(0, delay) : 0;
    element.classList.add(animationClass);
    if (revealDelay > 0) {
      element.style.setProperty("--public-reveal-delay", `${revealDelay}ms`);
    }
    element.dataset.publicRevealState = "pending";
    observer.observe(element);
    return () => {
      observer.disconnect();
      delete element.dataset.publicRevealState;
      element.classList.remove(animationClass);
      element.style.removeProperty("--public-reveal-delay");
    };
  }, [animation, delay, once, rootMargin, threshold]);

  return ref;
}
