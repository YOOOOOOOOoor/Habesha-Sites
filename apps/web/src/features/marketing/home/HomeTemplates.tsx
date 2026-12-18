import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link } from "react-router";
import { ArrowUpDown, ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import type { ResolvedHomepageContent, TemplateCategory } from "@habesha/contracts";
import { templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";
import { templateScreenshot } from "./homeAssets";
import { Accented, HomeImage, Icon, TEMPLATE_CATEGORY_LABELS, TEMPLATE_CATEGORY_ORDER } from "./homeUi";
import type { HomeFeaturedCard } from "./featuredTemplates";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A carousel card: the editor's name, description and card image win over the template's own. */
function TemplateCard({ card }: { card: HomeFeaturedCard }) {
  const { template, label, description, cardImage } = card;
  const screenshot = cardImage ? undefined : templateScreenshot(template.id, "desktop");
  const category = TEMPLATE_CATEGORY_LABELS[template.category];
  return <article className="lp-tcard" data-category={template.category}>
    <Link aria-label={`Preview the ${label} template (${category})`} className="lp-tcard-inner" to={templatePreviewPath(template)}>
      <div className="lp-bf lp-dark-bar">
        <div aria-hidden="true" className="lp-bf-bar"><i /><i /><i /><span className="lp-bf-url">{label} · preview</span></div>
        <div className="lp-bf-screen">
          {cardImage
            ? <HomeImage className="lp-tcard-photo" image={cardImage} sizes="(max-width: 640px) 86vw, 560px" />
            : screenshot
            ? <img alt={`${label} template, full page`} decoding="async" height={screenshot.height} loading="lazy" src={screenshot.src} width={screenshot.width} />
            : <div aria-hidden="true" className="lp-tcard-live"><LiveTemplatePreview isolateRestaurant={template.category === "restaurant"} template={template} /></div>}
          {screenshot && <span aria-hidden="true" className="lp-hint-scroll"><Icon icon={ArrowUpDown} />Previewing full page</span>}
        </div>
      </div>
      <div className="lp-tcard-meta">
        <div><h3>{label}</h3><p>{description ? `${category} · ${description}` : category}</p></div>
        <span aria-hidden="true" className="lp-go">Preview<Icon icon={ArrowUpRight} /></span>
      </div>
    </Link>
  </article>;
}

/** The dark Templates section: featured templates in a scroll-snapping track, with category filters. */
export function HomeTemplates({ content, cards, loading, error }: { content: ResolvedHomepageContent["examples"]; cards: HomeFeaturedCard[]; loading: boolean; error: boolean }) {
  const [filter, setFilter] = useState<TemplateCategory | "all">("all");
  const trackRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const [edges, setEdges] = useState({ atStart: true, atEnd: true });
  const categories = useMemo(() => TEMPLATE_CATEGORY_ORDER.filter((category) => cards.some((card) => card.template.category === category)), [cards]);
  const activeFilter = filter !== "all" && categories.includes(filter) ? filter : "all";
  const shown = activeFilter === "all" ? cards : cards.filter((card) => card.template.category === activeFilter);

  const updateTrack = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    const position = max > 0 ? track.scrollLeft / max : 1;
    const view = track.scrollWidth ? track.clientWidth / track.scrollWidth : 1;
    progressRef.current?.style.setProperty("--tp", Math.max(view, Math.min(1, view + position * (1 - view))).toFixed(3));
    const next = { atStart: track.scrollLeft < 4, atEnd: track.scrollLeft > max - 4 };
    setEdges((previous) => previous.atStart === next.atStart && previous.atEnd === next.atEnd ? previous : next);
  }, []);
  useEffect(() => {
    trackRef.current?.scrollTo({ left: 0 });
    updateTrack();
    window.addEventListener("resize", updateTrack, { passive: true });
    return () => window.removeEventListener("resize", updateTrack);
  }, [activeFilter, shown.length, updateTrack]);

  const step = (direction: 1 | -1) => {
    const track = trackRef.current;
    const card = track?.querySelector<HTMLElement>(".lp-tcard");
    track?.scrollBy({ left: direction * (card ? card.offsetWidth + 28 : 400), behavior: reducedMotion() ? "auto" : "smooth" });
  };
  // A gentle tilt that follows the mouse.
  const tilted = useRef<HTMLElement | null>(null);
  const untilt = () => { tilted.current?.style.removeProperty("--rx"); tilted.current?.style.removeProperty("--ry"); tilted.current = null; };
  const tilt = (event: ReactPointerEvent<HTMLDivElement>) => {
    const card = (event.target as Element).closest<HTMLElement>(".lp-tcard");
    const inner = card?.querySelector<HTMLElement>(".lp-tcard-inner") ?? null;
    if (inner !== tilted.current) untilt();
    if (!card || !inner || event.pointerType !== "mouse" || reducedMotion()) return;
    tilted.current = inner;
    const bounds = card.getBoundingClientRect();
    inner.style.setProperty("--ry", `${(((event.clientX - bounds.left) / bounds.width - 0.5) * 6).toFixed(2)}deg`);
    inner.style.setProperty("--rx", `${(-((event.clientY - bounds.top) / bounds.height - 0.5) * 5).toFixed(2)}deg`);
  };

  return <section aria-labelledby="tpl-title" className="lp-templates lp-on-dark" id="templates" tabIndex={-1}>
    <div className="lp-wrap lp-tpl-head">
      <div><span className="lp-kicker">{content.kicker}</span><h2 className="lp-h-lg" id="tpl-title"><Accented accent={content.headingAccent} text={content.heading} /></h2></div>
      {categories.length > 1 && <div className="lp-tpl-controls">
        <div aria-label="Filter templates by category" className="lp-chips" role="group">
          <button aria-pressed={activeFilter === "all"} className="lp-chip" onClick={() => setFilter("all")} type="button">All</button>
          {categories.map((category) => <button aria-pressed={activeFilter === category} className="lp-chip" key={category} onClick={() => setFilter(category)} type="button">{TEMPLATE_CATEGORY_LABELS[category]}</button>)}
        </div>
      </div>}
    </div>
    {loading && <p className="lp-wrap lp-tpl-status" role="status">Loading templates…</p>}
    {!loading && error && <p className="lp-wrap lp-tpl-status" role="alert">Templates could not be loaded. Please refresh the page to try again.</p>}
    {!loading && !error && cards.length === 0 && <p className="lp-wrap lp-tpl-status" role="status">New templates are on their way.</p>}
    {shown.length > 0 && <>
      <div aria-label="Template previews" aria-roledescription="carousel" className="lp-tpl-track" onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "ArrowRight") { event.preventDefault(); step(1); }
        if (event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
      }} onPointerLeave={untilt} onPointerMove={tilt} onScroll={() => window.requestAnimationFrame(updateTrack)} ref={trackRef} role="region" tabIndex={0}>
        {shown.map((card) => <TemplateCard card={card} key={card.template.id} />)}
      </div>
      <div className="lp-wrap lp-tpl-foot">
        <span><span aria-live="polite">{shown.length} template{shown.length === 1 ? "" : "s"}</span><span className="lp-hide-sm"> · hover a preview to see the full page</span></span>
        <div aria-hidden="true" className="lp-progress"><span ref={progressRef} /></div>
        <div className="lp-row" style={{ gap: 8 }}>
          <button aria-label="Previous templates" className="lp-round-btn" disabled={edges.atStart} onClick={() => step(-1)} type="button"><Icon icon={ChevronLeft} /></button>
          <button aria-label="Next templates" className="lp-round-btn" disabled={edges.atEnd} onClick={() => step(1)} type="button"><Icon icon={ChevronRight} /></button>
        </div>
      </div>
    </>}
  </section>;
}
