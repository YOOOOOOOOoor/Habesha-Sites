import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUpRight, Asterisk, Banknote, Check, Command, Pause, Play } from "lucide-react";
import type { HomepageTemplateRef, ResolvedHomepageContent } from "@habesha/contracts";
import { publicGalleryTemplates, templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { prefersLiteMotion } from "./liteMotion";
import { templateScreenshot, templatesWithScreenshot, type TemplateScreenshot } from "./homeAssets";
import { Accented, HomeImage, HomeLink, Icon, TEMPLATE_CATEGORY_LABELS } from "./homeUi";
import { useSlidingMarker } from "./useSlidingMarker";

const DEFAULT_SHOWCASE = { back: "restaurant-heritage", front: "cafe-heritage", phone: "personal-portfolio" } as const;
const SLIDE_MS = 2700;
const FACT_ICONS = [Asterisk, Command, Banknote, Check] as const;
const SHORT_FACTS: Readonly<Record<string, string>> = {
  "Free Essential plan": "Free plan",
  "No coding needed": "No code",
  "Pay in ETB with CBE or telebirr": "Pay in ETB",
};

export type ResolvedTemplateFrame = { templateId: string; screenshot: TemplateScreenshot; ref: HomepageTemplateRef; name: string };
/**
 * The template a screenshot frame shows: the chosen one when it is publicly visible and has the needed
 * screenshot, otherwise the frame's default, otherwise any visible template with a screenshot.
 * Until visibility is known (`visibleIds` undefined) nothing is shown, so a hidden template never appears.
 */
export function resolveTemplateFrame(ref: HomepageTemplateRef, kind: "desktop" | "mobile", fallbackId: string, visibleIds: ReadonlySet<string> | undefined): ResolvedTemplateFrame | undefined {
  if (!visibleIds) return undefined;
  for (const templateId of [ref.templateId, fallbackId, ...templatesWithScreenshot(kind)]) {
    const screenshot = templateScreenshot(templateId, kind);
    if (screenshot && visibleIds.has(templateId)) {
      const name = publicGalleryTemplates.find((template) => template.id === templateId)?.displayName ?? templateId;
      return { templateId, screenshot, ref: templateId === ref.templateId ? ref : { templateId, alt: "", decorative: true }, name };
    }
  }
  return undefined;
}

/** A template screenshot. Decorative unless the frame has alt text. */
export function FrameShot({ frame, lazy = false }: { frame?: ResolvedTemplateFrame; lazy?: boolean }) {
  if (!frame) return null;
  const { screenshot, ref } = frame;
  return <img alt={ref.decorative ? "" : ref.alt} decoding="async" height={screenshot.height} loading={lazy ? "lazy" : undefined} src={screenshot.src} width={screenshot.width} />;
}

const templateOf = (id: string) => publicGalleryTemplates.find((template) => template.id === id);
/** Up to three different designs: the editor's choices first, then visible designs of other business types. */
export function heroSlides(showcase: ResolvedHomepageContent["hero"]["showcase"], visibleIds: ReadonlySet<string> | undefined): ResolvedTemplateFrame[] {
  const slides: ResolvedTemplateFrame[] = [];
  const add = (frame?: ResolvedTemplateFrame) => { if (frame && slides.length < 3 && !slides.some((slide) => slide.templateId === frame.templateId)) slides.push(frame); };
  for (const slot of ["front", "back", "phone"] as const) add(resolveTemplateFrame(showcase[slot], "desktop", DEFAULT_SHOWCASE[slot], visibleIds));
  const rest = templatesWithScreenshot("desktop").filter((id) => visibleIds?.has(id));
  const newType = (id: string) => !slides.some((slide) => templateOf(slide.templateId)?.category === templateOf(id)?.category);
  for (const id of [...rest.filter(newType), ...rest]) add(resolveTemplateFrame({ templateId: id, alt: "", decorative: true }, "desktop", id, visibleIds));
  return slides;
}

/** The browser window that flips through designs. It pauses off screen, in a hidden tab and on request, and starts paused with reduced motion. */
function HeroCanvas({ hero, slides }: { hero: ResolvedHomepageContent["hero"]; slides: ResolvedTemplateFrame[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const onScreen = useRef(true);
  const count = slides.length;
  const current = count ? index % count : 0;
  useSlidingMarker(tabsRef, markerRef, `${current}/${count}`);
  useEffect(() => {
    if (prefersLiteMotion() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPaused(true);
    const canvas = canvasRef.current;
    if (!canvas || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => { onScreen.current = entry!.isIntersecting; });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (paused || count < 2) return;
    const timer = window.setInterval(() => { if (onScreen.current && !document.hidden) setIndex((value) => (value + 1) % count); }, SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [paused, count, index]);

  const slide = slides[current];
  const template = slide && templateOf(slide.templateId);
  const labels = slides.map((item) => { const category = templateOf(item.templateId)?.category; return category && slides.filter((other) => templateOf(other.templateId)?.category === category).length === 1 ? TEMPLATE_CATEGORY_LABELS[category] : item.name; });
  const screen = <>
    <span className="lp-win-bar"><i aria-hidden="true" /><strong key={slide?.templateId}>{slide?.name}</strong><Icon className="lp-i-18" icon={ArrowUpRight} /></span>
    <span className="lp-win-screen">{slides.map((item, position) => <span aria-hidden={position !== current || undefined} data-shown={position === current || undefined} key={item.templateId}><FrameShot frame={item} /></span>)}</span>
  </>;
  return <div className="lp-canvas" ref={canvasRef}>
    {template ? <Link aria-label={`Preview the ${slide.name} design`} className="lp-window" to={templatePreviewPath(template)}>{screen}</Link> : <div aria-hidden="true" className="lp-window">{screen}</div>}
    {hero.menuCard.visible && <div aria-hidden="true" className="lp-menu-card"><HomeImage eager image={{ ...hero.menuCard.image, decorative: true }} /><span><small>{hero.menuCard.label}</small><strong>{hero.menuCard.title}</strong></span></div>}
    {count > 1 && <>
      <div aria-label="Choose a design" className="lp-swatches" ref={tabsRef} role="group">
        <span aria-hidden="true" className="lp-marker" ref={markerRef} />
        {slides.map((item, position) => <button aria-pressed={position === current} key={item.templateId} onClick={() => setIndex(position)} type="button">{labels[position]}</button>)}
      </div>
      <button aria-label={paused ? "Play the design slideshow" : "Pause the design slideshow"} className="lp-play" onClick={() => setPaused((value) => !value)} type="button"><Icon icon={paused ? Play : Pause} /></button>
    </>}
  </div>;
}

export function HomeHero({ hero, visibleIds, isShown }: { hero: ResolvedHomepageContent["hero"]; visibleIds?: ReadonlySet<string>; isShown: (destination: string) => boolean }) {
  const slides = useMemo(() => heroSlides(hero.showcase, visibleIds), [hero.showcase, visibleIds]);
  return <section aria-labelledby="hero-title" className="lp-hero" data-home-hero id="top" tabIndex={-1}>
    <div className="lp-wrap lp-board">
      <div className="lp-lead-col" data-home-hero-copy>
        <h1 id="hero-title"><Accented accent={hero.headingAccent} text={hero.heading} /></h1>
        <p className="lp-lead">{hero.description}</p>
        <div className="lp-hero-cta">
          {isShown(hero.primaryDestination) && <HomeLink className="lp-btn lp-btn-sun" destination={hero.primaryDestination}>{hero.primaryLabel}<span aria-hidden="true" className="lp-btn-dot"><Icon icon={ArrowUpRight} /></span></HomeLink>}
          {isShown(hero.secondaryDestination) && <HomeLink className="lp-btn lp-btn-text" destination={hero.secondaryDestination}>{hero.secondaryLabel}<Icon icon={hero.secondaryDestination.startsWith("#") ? ArrowDown : ArrowUpRight} /></HomeLink>}
        </div>
      </div>
      <HeroCanvas hero={hero} slides={slides} />
      <div className="lp-strip">
        {hero.facts.length > 0 && <ul>{hero.facts.map((fact, index) => <li key={fact}><span aria-hidden="true"><Icon className="lp-i-18" icon={FACT_ICONS[index] ?? Check} /></span>{SHORT_FACTS[fact] ? <><b className="lp-fact-long">{fact}</b><b className="lp-fact-short">{SHORT_FACTS[fact]}</b></> : fact}</li>)}</ul>}
        {isShown("#how-it-works") && <a href="#how-it-works">How it works<span aria-hidden="true"><Icon icon={ArrowDown} /></span></a>}
      </div>
    </div>
  </section>;
}
