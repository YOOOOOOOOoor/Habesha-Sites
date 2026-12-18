import { useEffect, useState, type RefObject } from "react";

/**
 * True once the hero has scrolled out of view. The condensed bar is rendered on the server as
 * hidden and inert; without JavaScript (or without IntersectionObserver) it simply stays hidden
 * and the normal header keeps working.
 * `anchorRef` is any element inside the site; `heroSelector` finds the hero from the site root,
 * so the hero markup itself needs no ref.
 */
export function useStickyAfterHero(anchorRef: RefObject<HTMLElement | null>, siteSelector: string, heroSelector: string) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const anchor = anchorRef.current;
    const hero = anchor?.closest(siteSelector)?.querySelector(heroSelector);
    const view = anchor?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
    if (!hero || !view || typeof view.IntersectionObserver !== "function") return;
    const observer = new view.IntersectionObserver(([entry]) => {
      if (!entry) return;
      setShown(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    }, { threshold: 0 });
    observer.observe(hero);
    return () => observer.disconnect();
  }, [anchorRef, siteSelector, heroSelector]);
  return shown;
}
