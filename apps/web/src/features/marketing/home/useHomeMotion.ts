import { useEffect, type RefObject } from "react";

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

/**
 * Homepage motion, ported from the design prototype. One passive scroll listener and one
 * requestAnimationFrame loop write CSS custom properties; CSS turns them into transform, opacity and
 * clip-path. Only sections on screen are updated, and with reduced motion nothing moves. The How it
 * works steps run on their own (useStorySteps).
 *
 * `layoutKey` re-binds the elements when sections appear or disappear.
 */
export function useHomeMotion(rootRef: RefObject<HTMLElement | null>, layoutKey: string) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Hero depth (cursor and scroll) is for desktops with a mouse; touch devices get a still composition.
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const hero = root.querySelector<HTMLElement>("[data-home-hero]");
    const reveal = root.querySelector<HTMLElement>("[data-home-reveal] .lp-reveal");
    const tile = root.querySelector<HTMLElement>("[data-home-parallax-tile]");
    const cta = root.querySelector<HTMLElement>("[data-home-cta]");

    const visible = new Set<Element>();
    let frameId = 0;
    const request = () => { if (!frameId) frameId = window.requestAnimationFrame(frame); };
    const io = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => { entries.forEach((entry) => entry.isIntersecting ? visible.add(entry.target) : visible.delete(entry.target)); request(); }, { rootMargin: "120px 0px" })
      : undefined;
    const observed = [hero, reveal, tile, cta].filter((element): element is HTMLElement => Boolean(element));
    observed.forEach((element) => io ? io.observe(element) : visible.add(element));

    // Hero: pointer depth (mouse on a fine-pointer device only) eased toward its target, plus scroll depth.
    let mx = 0, my = 0, tx = 0, ty = 0;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !hero || !finePointer.matches) return;
      const bounds = hero.getBoundingClientRect();
      tx = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
      ty = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
      request();
    };
    const onPointerLeave = () => { tx = 0; ty = 0; request(); };
    const progressThrough = (element: HTMLElement) => {
      const bounds = element.getBoundingClientRect();
      return clamp((window.innerHeight - bounds.top) / (window.innerHeight + bounds.height));
    };
    function frame() {
      frameId = 0;
      if (reduce.matches) return;
      mx += (tx - mx) * 0.08; my += (ty - my) * 0.08;
      if (hero && visible.has(hero) && finePointer.matches) {
        hero.style.setProperty("--mx", mx.toFixed(3));
        hero.style.setProperty("--my", my.toFixed(3));
        hero.style.setProperty("--sy", clamp(window.scrollY / (hero.offsetHeight || 1)).toFixed(3));
      }
      if (reveal && visible.has(reveal)) {
        reveal.style.setProperty("--rv", clamp((window.innerHeight - reveal.getBoundingClientRect().top) / (window.innerHeight * 0.75)).toFixed(3));
        reveal.style.setProperty("--rp", progressThrough(reveal).toFixed(3));
      }
      if (tile && visible.has(tile)) tile.style.setProperty("--fp", (progressThrough(tile) - 0.5).toFixed(3));
      if (cta && visible.has(cta)) cta.style.setProperty("--cp", (progressThrough(cta) - 0.5).toFixed(3));
      if (Math.abs(tx - mx) > 0.002 || Math.abs(ty - my) > 0.002) request();
    }
    const onMotionPreference = () => {
      if (!finePointer.matches) { tx = ty = mx = my = 0; for (const name of ["--mx", "--my", "--sy"]) hero?.style.removeProperty(name); }
      if (!reduce.matches) request();
    };

    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request, { passive: true });
    hero?.addEventListener("pointermove", onPointerMove, { passive: true });
    hero?.addEventListener("pointerleave", onPointerLeave);
    reduce.addEventListener("change", onMotionPreference);
    finePointer.addEventListener("change", onMotionPreference);
    root.dataset.motion = "on";
    if (!reduce.matches) request();
    return () => {
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      hero?.removeEventListener("pointermove", onPointerMove);
      hero?.removeEventListener("pointerleave", onPointerLeave);
      reduce.removeEventListener("change", onMotionPreference);
      finePointer.removeEventListener("change", onMotionPreference);
      io?.disconnect();
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [rootRef, layoutKey]);
}
