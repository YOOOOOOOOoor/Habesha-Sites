import { useCallback, useEffect, useMemo, useRef, useState, } from "react";
import { Link } from "react-router";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import type { ResolvedHomepageContent, TemplateCategory } from "@habesha/contracts";
import { templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";
import { templateScreenshot } from "./homeAssets";
import { Accented, HomeImage, Icon, TEMPLATE_CATEGORY_LABELS, TEMPLATE_CATEGORY_ORDER } from "./homeUi";
import { useSlidingMarker } from "./useSlidingMarker";
import type { HomeFeaturedCard } from "./featuredTemplates";

const TRACK_GAP = 16;
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A carousel card: the editor's name, description and card image win over the template's own. */
function TemplateCard({ card }: { card: HomeFeaturedCard }) {
  const { template, label, description, cardImage } = card;
  const screenshot = cardImage ? undefined : templateScreenshot(template.id, "desktop");
  const category = TEMPLATE_CATEGORY_LABELS[template.category];
  return <article className="lp-tcard" data-category={template.category}>
    <div className="lp-tcard-inner">
      {/* The link covers the card instead of wrapping it: a live preview has links of its own. */}
      <Link aria-label={`Preview the ${label} template (${category})`} className="lp-tcard-link" to={templatePreviewPath(template)} />
      <div className="lp-tcard-shot">
          {cardImage
            ? <HomeImage className="lp-tcard-photo" image={cardImage} sizes="(max-width: 640px) 86vw, 560px" />
            : screenshot
            ? <img alt={`${label} template, full page`} decoding="async" height={screenshot.height} loading="lazy" src={screenshot.src} width={screenshot.width} />
            : <div aria-hidden="true" className="lp-tcard-live"><LiveTemplatePreview isolateRestaurant={template.category === "restaurant"} template={template} /></div>}
      </div>
      <div className="lp-tcard-meta">
        <div><h3>{label}</h3><p>{description ? `${category} · ${description}` : category}</p></div>
        <span aria-hidden="true" className="lp-go"><Icon className="lp-i-18" icon={ArrowUpRight} /></span>
      </div>
    </div>
  </article>;
}

/** The template library: featured templates in a scroll-snapping row, with category filters and previous/next buttons. */
export function HomeTemplates({ content, cards, loading, error }: { content: ResolvedHomepageContent["examples"]; cards: HomeFeaturedCard[]; loading: boolean; error: boolean }) {
  const [filter, setFilter] = useState<TemplateCategory | "all">("all");
  const trackRef = useRef<HTMLDivElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const [edges, setEdges] = useState({ atStart: true, atEnd: true, range: "" });
  const categories = useMemo(() => TEMPLATE_CATEGORY_ORDER.filter((category) => cards.some((card) => card.template.category === category)), [cards]);
  const activeFilter = filter !== "all" && categories.includes(filter) ? filter : "all";
  const shown = activeFilter === "all" ? cards : cards.filter((card) => card.template.category === activeFilter);

  const updateTrack = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    const total = track.children.length;
    const stride = (track.firstElementChild?.getBoundingClientRect().width ?? 0) + TRACK_GAP;
    const first = Math.min(total, Math.round(track.scrollLeft / stride) + 1);
    const last = Math.min(total, first + Math.max(1, Math.round((track.clientWidth + TRACK_GAP) / stride)) - 1);
    const next = { atStart: track.scrollLeft < 4, atEnd: track.scrollLeft > max - 4, range: `${first === last ? first : `${first}–${last}`} / ${total}` };
    setEdges((previous) => previous.atStart === next.atStart && previous.atEnd === next.atEnd && previous.range === next.range ? previous : next);
  }, []);
  useEffect(() => {
    trackRef.current?.scrollTo({ left: 0 });
    updateTrack();
    window.addEventListener("resize", updateTrack, { passive: true });
    return () => window.removeEventListener("resize", updateTrack);
  }, [activeFilter, shown.length, updateTrack]);
  useSlidingMarker(filtersRef, markerRef, `${activeFilter}/${categories.length}`);

  const step = (direction: 1 | -1) => {
    const track = trackRef.current;
    const card = track?.querySelector<HTMLElement>(".lp-tcard");
    track?.scrollBy({ left: direction * (card ? card.offsetWidth + TRACK_GAP : 400), behavior: reducedMotion() ? "auto" : "smooth" });
  };
  return <section aria-labelledby="tpl-title" className="lp-wrap lp-sec lp-templates" id="templates" tabIndex={-1}>
    <div className="lp-tpl-head">
      <div><h2 id="tpl-title"><Accented accent={content.headingAccent} text={content.heading} /></h2></div>
      {shown.length > 0 && <div className="lp-rail-tools">
        <span aria-hidden="true">{edges.range}</span>
        <button aria-label="Previous templates" disabled={edges.atStart} onClick={() => step(-1)} type="button"><Icon className="lp-i-18" icon={ArrowLeft} /></button>
        <button aria-label="Next templates" disabled={edges.atEnd} onClick={() => step(1)} type="button"><Icon className="lp-i-18" icon={ArrowRight} /></button>
      </div>}
    </div>
    {categories.length > 1 && <div aria-label="Filter templates by category" className="lp-chips" ref={filtersRef} role="group">
      <span aria-hidden="true" className="lp-marker" ref={markerRef} />
      <button aria-pressed={activeFilter === "all"} className="lp-chip" onClick={() => setFilter("all")} type="button">All</button>
      {categories.map((category) => <button aria-pressed={activeFilter === category} className="lp-chip" key={category} onClick={() => setFilter(category)} type="button">{TEMPLATE_CATEGORY_LABELS[category]}</button>)}
    </div>}
    <span aria-live="polite" className="lp-sr-only">{cards.length > 0 ? `${shown.length} template${shown.length === 1 ? "" : "s"}` : ""}</span>
    {loading && <p className="lp-tpl-status" role="status">Loading templates…</p>}
    {!loading && error && <p className="lp-tpl-status" role="alert">Templates could not be loaded. Please refresh the page to try again.</p>}
    {!loading && !error && cards.length === 0 && <p className="lp-tpl-status" role="status">New templates are on their way.</p>}
    {shown.length > 0 &&
      <div aria-label="Template previews" aria-roledescription="carousel" className="lp-tpl-track" onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "ArrowRight") { event.preventDefault(); step(1); }
        if (event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
      }} onScroll={() => window.requestAnimationFrame(updateTrack)} ref={trackRef} role="region" tabIndex={0}>
        {shown.map((card) => <TemplateCard card={card} key={card.template.id} />)}
      </div>}
  </section>;
}
