import { useLayoutEffect, type RefObject } from "react";

/**
 * Moves a pill (`markerRef`) behind the marked item of a row of links or buttons: the one with
 * aria-current or aria-pressed="true". CSS animates the move. `key` changes when the marked item does.
 */
export function useSlidingMarker(rowRef: RefObject<HTMLElement | null>, markerRef: RefObject<HTMLElement | null>, key: unknown) {
  useLayoutEffect(() => {
    const row = rowRef.current;
    const marker = markerRef.current;
    if (!row || !marker) return;
    const place = () => {
      const target = row.querySelector<HTMLElement>("[aria-current], [aria-pressed='true']");
      marker.style.opacity = target ? "1" : "0";
      if (!target) return;
      marker.style.width = `${target.offsetWidth}px`;
      marker.style.height = `${target.offsetHeight}px`;
      marker.style.transform = `translate(${target.offsetLeft}px, ${target.offsetTop}px)`;
    };
    place();
    if (!("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(place);
    observer.observe(row);
    return () => observer.disconnect();
  }, [rowRef, markerRef, key]);
}
