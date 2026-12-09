import { useEffect, useRef, type ReactNode } from "react";
import "@/styles/publicEntranceReveal.css";

/** Reveals direct page groups on entry, optionally only the first time. */
export function PublicEntranceReveal({ children, className = "", once = true, disabled = false, mobileTargetSelector }: { children: ReactNode; className?: string; once?: boolean; disabled?: boolean; mobileTargetSelector?: string }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (disabled || !root) return;

    const directTargets = Array.from(root.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
    if (!directTargets.length) return;
    const templateRoot = root.closest<HTMLElement>("[data-template-renderer], .restaurant-shell");
    const revealedTargets = new WeakSet<HTMLElement>();
    const mobileQuery = mobileTargetSelector ? window.matchMedia("(max-width: 700px)") : undefined;
    const showWithoutMotion = (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      || !("IntersectionObserver" in window);
    if (showWithoutMotion) {
      if (mobileQuery?.matches && mobileTargetSelector) root.querySelectorAll<HTMLElement>(mobileTargetSelector).forEach((target) => { target.dataset.publicEntrance = "visible"; });
      return;
    }
    let targets = directTargets;
    let observer: IntersectionObserver | undefined;
    const clearTargets = () => targets.forEach((target) => {
      delete target.dataset.publicEntrance;
      target.style.removeProperty("--public-entrance-index");
    });
    const syncObserver = () => {
      observer?.disconnect();
      observer = undefined;
      clearTargets();
      targets = mobileQuery?.matches && mobileTargetSelector
        ? Array.from(root.querySelectorAll<HTMLElement>(mobileTargetSelector))
        : directTargets;
      if (!targets.length) return;
      if (templateRoot?.dataset.disableAnimations === "true") return;
      targets.forEach((target, index) => {
        target.dataset.publicEntrance = revealedTargets.has(target) ? "visible" : "pending";
        target.style.setProperty("--public-entrance-index", String(Math.min(index, 8)));
      });
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.08) {
            revealedTargets.add(target);
            target.dataset.publicEntrance = "visible";
            if (once) observer?.unobserve(target);
          } else if (!once && !revealedTargets.has(target)) {
            target.dataset.publicEntrance = "pending";
          }
        }
      }, { rootMargin: "-8% 0px -8% 0px", threshold: 0.08 });
      targets.forEach((target) => observer?.observe(target));
    };
    syncObserver();
    mobileQuery?.addEventListener("change", syncObserver);
    const settingsObserver = templateRoot && typeof MutationObserver !== "undefined"
      ? new MutationObserver(syncObserver)
      : undefined;
    settingsObserver?.observe(templateRoot!, { attributes: true, attributeFilter: ["data-disable-animations"] });

    return () => {
      settingsObserver?.disconnect();
      observer?.disconnect();
      mobileQuery?.removeEventListener("change", syncObserver);
      clearTargets();
    };
  }, [disabled, mobileTargetSelector]);

  if (disabled) return <>{children}</>;
  return <div className={`public-entrance-group ${className}`.trim()} ref={rootRef}>{children}</div>;
}
