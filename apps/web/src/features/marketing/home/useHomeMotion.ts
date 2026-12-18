import { useEffect, type RefObject } from "react";
import { STORY_STAGES } from "./HomeStory";

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

/**
 * Homepage motion, ported from the design prototype. One passive scroll listener and one
 * requestAnimationFrame loop write CSS custom properties; CSS turns them into transform, opacity and
 * clip-path. Nothing hijacks scrolling, and only sections on screen are updated. With reduced motion
 * nothing moves: the story shows its final state and every step is open.
 *
 * `layoutKey` re-binds the elements when sections appear or disappear.
 */
export function useHomeMotion(rootRef: RefObject<HTMLElement | null>, layoutKey: string) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const hero = root.querySelector<HTMLElement>("[data-home-hero]");
    const story = root.querySelector<HTMLElement>("[data-home-story]");
    const stage = story?.querySelector<HTMLElement>("[data-home-stage]") ?? null;
    const steps = story ? [...story.querySelectorAll<HTMLElement>("[data-home-steps] > li")] : [];
    const reveal = root.querySelector<HTMLElement>("[data-home-reveal] .lp-reveal");
    const tile = root.querySelector<HTMLElement>("[data-home-parallax-tile]");
    const cta = root.querySelector<HTMLElement>("[data-home-cta]");

    const setStage = (index: number) => {
      if (!stage || stage.dataset.stage === String(index)) return;
      stage.dataset.stage = String(index);
      steps.forEach((item, i) => { item.dataset.state = i === index ? "active" : i < index ? "done" : ""; });
    };
    const showFinalState = () => {
      if (!story) return;
      for (const name of ["--s1", "--s2", "--s3"]) story.style.setProperty(name, "1");
      setStage(3);
      steps.forEach((item) => { item.dataset.state = "active"; item.style.removeProperty("--fill"); });
    };

    const visible = new Set<Element>();
    let frameId = 0;
    const request = () => { if (!frameId) frameId = window.requestAnimationFrame(frame); };
    const io = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => { entries.forEach((entry) => entry.isIntersecting ? visible.add(entry.target) : visible.delete(entry.target)); request(); }, { rootMargin: "120px 0px" })
      : undefined;
    const observed = [hero, story, reveal, tile, cta].filter((element): element is HTMLElement => Boolean(element));
    observed.forEach((element) => io ? io.observe(element) : visible.add(element));

    // Hero: pointer depth (mouse only) eased toward its target, plus scroll depth.
    let mx = 0, my = 0, tx = 0, ty = 0;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !hero) return;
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
    const storyFrame = () => {
      if (!story) return;
      const bounds = story.getBoundingClientRect();
      const span = bounds.height - window.innerHeight;
      const progress = span > 0 ? clamp(-bounds.top / span) : 1;
      story.style.setProperty("--s1", clamp((progress - 0.12) / 0.2).toFixed(3));
      story.style.setProperty("--s2", clamp((progress - 0.38) / 0.22).toFixed(3));
      story.style.setProperty("--s3", clamp((progress - 0.66) / 0.2).toFixed(3));
      setStage(progress < STORY_STAGES[1] ? 0 : progress < STORY_STAGES[2] ? 1 : progress < STORY_STAGES[3] ? 2 : 3);
      steps.forEach((item, i) => item.style.setProperty("--fill", clamp((progress - STORY_STAGES[i]!) / 0.26).toFixed(3)));
    };
    function frame() {
      frameId = 0;
      if (reduce.matches) return;
      mx += (tx - mx) * 0.08; my += (ty - my) * 0.08;
      if (hero && visible.has(hero)) {
        hero.style.setProperty("--mx", mx.toFixed(3));
        hero.style.setProperty("--my", my.toFixed(3));
        hero.style.setProperty("--sy", clamp(window.scrollY / (hero.offsetHeight || 1)).toFixed(3));
      }
      if (story && visible.has(story)) storyFrame();
      if (reveal && visible.has(reveal)) {
        reveal.style.setProperty("--rv", clamp((window.innerHeight - reveal.getBoundingClientRect().top) / (window.innerHeight * 0.75)).toFixed(3));
        reveal.style.setProperty("--rp", progressThrough(reveal).toFixed(3));
      }
      if (tile && visible.has(tile)) tile.style.setProperty("--fp", (progressThrough(tile) - 0.5).toFixed(3));
      if (cta && visible.has(cta)) cta.style.setProperty("--cp", (progressThrough(cta) - 0.5).toFixed(3));
      if (Math.abs(tx - mx) > 0.002 || Math.abs(ty - my) > 0.002) request();
    }
    const onMotionPreference = () => { if (reduce.matches) showFinalState(); else { setStage(0); request(); } };

    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request, { passive: true });
    hero?.addEventListener("pointermove", onPointerMove, { passive: true });
    hero?.addEventListener("pointerleave", onPointerLeave);
    reduce.addEventListener("change", onMotionPreference);
    root.dataset.motion = "on";
    if (reduce.matches) showFinalState(); else request();
    return () => {
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      hero?.removeEventListener("pointermove", onPointerMove);
      hero?.removeEventListener("pointerleave", onPointerLeave);
      reduce.removeEventListener("change", onMotionPreference);
      io?.disconnect();
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [rootRef, layoutKey]);
}
