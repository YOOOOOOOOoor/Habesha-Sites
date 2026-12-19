import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import { HomeLink, Icon } from "./homeUi";

/**
 * Phones only (CSS): a bar with the hero's actions, pinned to the bottom of the screen once the hero's
 * own buttons have scrolled away. It steps aside while How it works, the closing call to action or the
 * footer is on screen, so it never covers the steps or repeats a button the visitor can already see.
 */
export function HomeMobileCta({ hero, isShown, layoutKey }: { hero: ResolvedHomepageContent["hero"]; isShown: (destination: string) => boolean; layoutKey: string }) {
  const [shown, setShown] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const primary = isShown(hero.primaryDestination);
  const secondary = isShown(hero.secondaryDestination);

  useEffect(() => {
    const root = barRef.current?.closest(".lp-home");
    if (!root || !("IntersectionObserver" in window)) return;
    const heroButtons = root.querySelector(".lp-hero-cta");
    const blockers = [root.querySelector("[data-home-story]"), root.querySelector("[data-home-cta]"), root.querySelector(".lp-site-foot")].filter((element): element is Element => Boolean(element));
    const onScreen = new Set<Element>();
    const update = () => {
      const pastHero = heroButtons ? !onScreen.has(heroButtons) && heroButtons.getBoundingClientRect().bottom < 0 : window.scrollY > window.innerHeight * 0.6;
      setShown(pastHero && !blockers.some((element) => onScreen.has(element)));
    };
    const observer = new IntersectionObserver((entries) => { entries.forEach((entry) => entry.isIntersecting ? onScreen.add(entry.target) : onScreen.delete(entry.target)); update(); });
    [heroButtons, ...blockers].forEach((element) => element && observer.observe(element));
    window.addEventListener("scroll", update, { passive: true });
    return () => { observer.disconnect(); window.removeEventListener("scroll", update); };
  }, [layoutKey, primary]);

  if (!primary) return null;
  return <div aria-hidden={shown ? undefined : true} className="lp-mcta" data-shown={shown} inert={!shown} ref={barRef}>
    {secondary && <HomeLink className="lp-mcta-secondary" destination={hero.secondaryDestination}>{hero.secondaryLabel}</HomeLink>}
    <HomeLink className="lp-mcta-primary" destination={hero.primaryDestination}>{hero.primaryLabel}<Icon className="lp-i-arrow" icon={ArrowRight} /></HomeLink>
  </div>;
}
