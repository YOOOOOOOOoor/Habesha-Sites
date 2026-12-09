import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { ArrowLeft, ArrowRight, MoveUpRight } from "lucide-react";
import { Link } from "react-router";
import { TemplateCategorySchema, type CatalogTemplate, type HomepageContent, type TemplateCategory } from "@habesha/contracts";
import { publicPreviewTemplate, templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { isHomepageDestinationAvailable } from "@/features/marketing/homepageSectionNavigation";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";
import "@/styles/homepageEditorial.css";

const categoryLabels: Record<TemplateCategory, string> = {
  restaurant: "Restaurant",
  "cafe-bakery": "Caf\u00e9 & Bakery",
  personal: "Personal",
  "furniture-interior": "Furniture & Interior",
  "business-services": "Business & Services",
  "e-commerce": "E-commerce",
};
const categoryOrder = TemplateCategorySchema.options;
const categoryById = new Map(Object.entries(categoryLabels) as [TemplateCategory, string][]);
function HeroTemplateComposition({ templates, publicTemplateCount, loading }: { templates: readonly CatalogTemplate[]; publicTemplateCount?: number; loading: boolean }) {
  const previewTemplates = templates.slice(0, 3).map(publicPreviewTemplate);
  return <div className="homepage-hero-art" aria-label={`${templates.length} featured live template previews`} aria-busy={loading}>
    <span className="homepage-hero-art__orbit" aria-hidden="true" />
    {!loading && previewTemplates[0] && <div className="homepage-hero-art__preview homepage-hero-art__preview--main"><LiveTemplatePreview isolateViewportOnMobile template={previewTemplates[0]} /><span>{previewTemplates[0].displayName}</span></div>}
    {!loading && previewTemplates[1] && <div className="homepage-hero-art__preview homepage-hero-art__preview--upper"><LiveTemplatePreview isolateRestaurant={previewTemplates[1].category === "restaurant"} isolateViewportOnMobile template={previewTemplates[1]} /><span>{previewTemplates[1].displayName}</span></div>}
    {!loading && previewTemplates[2] && <div className="homepage-hero-art__preview homepage-hero-art__preview--lower"><LiveTemplatePreview isolateRestaurant={previewTemplates[2].category === "restaurant"} isolateViewportOnMobile template={previewTemplates[2]} /><span>{previewTemplates[2].displayName}</span></div>}
    {loading && <div aria-label="Loading Featured template previews" className="homepage-hero-art__loading" role="status">
      <span className="homepage-hero-art__preview homepage-hero-art__preview--main"><i /></span>
      <span className="homepage-hero-art__preview homepage-hero-art__preview--upper"><i /></span>
      <span className="homepage-hero-art__preview homepage-hero-art__preview--lower"><i /></span>
    </div>}
    {!loading && templates.length === 0 && <div className="homepage-hero-art__empty" role="status">Featured template previews will appear here.</div>}
    <div className="homepage-hero-art__count"><strong>{publicTemplateCount ?? "—"}</strong><span>ready-to-explore designs</span></div>
  </div>;
}

export function HomepageBusinessCategories({ templates }: { templates: readonly CatalogTemplate[] }) {
  const counts = new Map<TemplateCategory, number>();
  for (const template of templates) counts.set(template.category, (counts.get(template.category) ?? 0) + 1);
  const categories = categoryOrder.filter((id) => (counts.get(id) ?? 0) > 0);
  return <section className="homepage-editorial-section homepage-categories" aria-labelledby="homepage-categories-title">
    <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-section-heading">
      <div><p className="homepage-eyebrow">Find your field</p><h2 id="homepage-categories-title">Made for the work you do.</h2></div>
      <Link className="homepage-text-link" to="/templates">Browse the collection <ArrowRight aria-hidden="true" size={16} /></Link>
    </div></PublicEntranceReveal>
    <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-category-grid">
      {categories.map((categoryId, index) => {
        const count = counts.get(categoryId)!;
        return <Link className="homepage-category-card" key={categoryId} to="/templates">
          <span className="homepage-category-card__number">{String(index + 1).padStart(2, "0")}</span>
          <span className="homepage-category-card__meta">{count} {count === 1 ? "template" : "templates"}</span>
          <strong>{categoryLabels[categoryId]}</strong>
          <span aria-hidden="true" className="homepage-category-card__arrow"><MoveUpRight size={19} /></span>
        </Link>;
      })}
    </div></PublicEntranceReveal>
  </section>;
}
export function HomepageTemplatesSection({ templates, loading, error = false, heading }: { templates: readonly CatalogTemplate[]; loading: boolean; error?: boolean; heading: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({ pointerId: -1, startX: 0, lastX: 0, active: false, dragged: false });
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const scroll = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: direction * track.clientWidth * 0.82, behavior: reduceMotion ? "auto" : "smooth" });
  };
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    suppressClickRef.current = false;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, lastX: event.clientX, active: true, dragged: false };
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    const distanceFromStart = event.clientX - drag.startX;
    if (!drag.dragged && Math.abs(distanceFromStart) < 5) return;
    if (!drag.dragged) {
      drag.dragged = true;
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    const delta = event.clientX - drag.lastX;
    event.currentTarget.scrollLeft -= delta;
    drag.lastX = event.clientX;
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    if (drag.dragged) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 250);
    }
    dragRef.current = { ...drag, active: false, pointerId: -1 };
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const suppressDraggedClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current || event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = false;
  };
  const endUncapturedDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.active && !drag.dragged && drag.pointerId === event.pointerId) dragRef.current = { ...drag, active: false, pointerId: -1 };
  };
  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.shiftKey || event.deltaX !== 0 || event.deltaY === 0) return;
    event.preventDefault();
    event.currentTarget.scrollBy({ left: event.deltaY, behavior: "auto" });
  };

  return <section className="homepage-editorial-section homepage-featured" id="examples" aria-labelledby="homepage-showcase-title">
    <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-section-heading homepage-featured__heading">
      <div><p className="homepage-eyebrow">Explore designs for your kind of work.</p><h2 id="homepage-showcase-title">{heading}</h2></div>
      <div className="homepage-featured__actions">
        <Link className="homepage-text-link" to="/templates">Explore all templates <ArrowRight aria-hidden="true" size={16} /></Link>
        <div className="homepage-carousel-controls" aria-label="Template showcase controls">
          <button aria-label="Show previous templates" onClick={() => scroll(-1)} type="button"><ArrowLeft aria-hidden="true" size={17} /></button>
          <button aria-label="Show next templates" onClick={() => scroll(1)} type="button"><ArrowRight aria-hidden="true" size={17} /></button>
        </div>
      </div>
    </div></PublicEntranceReveal>
    <PublicEntranceReveal once className="homepage-entrance-group homepage-entrance-group--cards"><div
      className={`homepage-template-track${dragging ? " homepage-template-track--dragging" : ""}`}
      onClickCapture={suppressDraggedClick}
      onDragStart={(event) => event.preventDefault()}
      onPointerCancel={endDrag}
      onPointerDown={startDrag}
      onPointerLeave={endUncapturedDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onWheel={handleWheel}
      ref={trackRef}
    >
      {templates.map((template) => <article className="homepage-template-card" key={template.id}>
        <div className="homepage-template-card__preview">
          <LiveTemplatePreview isolateRestaurant={template.category === "restaurant"} isolateViewportOnMobile template={template} />
          <Link aria-label={`Preview ${template.displayName}`} className="homepage-template-card__preview-link" rel="noopener noreferrer" target="_blank" to={templatePreviewPath(template)}><span className="homepage-template-card__preview-action">Preview <MoveUpRight aria-hidden="true" size={14} /></span></Link>
        </div>
        <div className="homepage-template-card__body">
          <p>{categoryById.get(template.category)}</p>
          <h3>{template.displayName}</h3>
          <Link rel="noopener noreferrer" target="_blank" to={templatePreviewPath(template)}>Preview <ArrowRight aria-hidden="true" size={15} /></Link>
        </div>
      </article>)}
      {templates.length === 0 && <p className="homepage-template-track__empty" role={error ? "alert" : "status"}>{loading ? "Loading public templates…" : error ? "We couldn’t load templates right now. Please try again later." : "No public templates are available yet."}</p>}
    </div></PublicEntranceReveal>
  </section>;
}

export function HomepageHeroSection({ homepage, showCustomerLinks, featuredTemplates, featuredTemplatesLoading = false, publicTemplateCount, sectionLinksReady = true }: { homepage: HomepageContent; showCustomerLinks: boolean; featuredTemplates: readonly CatalogTemplate[]; featuredTemplatesLoading?: boolean; publicTemplateCount?: number; sectionLinksReady?: boolean }) {
  const showPrimaryAction = showCustomerLinks && isHomepageDestinationAvailable(homepage.hero.primaryDestination, homepage.sections, sectionLinksReady);
  const showSecondaryAction = showCustomerLinks && isHomepageDestinationAvailable(homepage.hero.secondaryDestination, homepage.sections, sectionLinksReady);
  return <section className="homepage-editorial-hero" id="home" aria-labelledby="homepage-hero-title">
      <div className="homepage-editorial-hero__inner">
        <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-editorial-hero__copy">
          <h1 id="homepage-hero-title">{homepage.hero.heading.trim().replace(/\s+(\S+)$/u, "")} <span>{homepage.hero.heading.trim().match(/\S+$/u)?.[0]}</span></h1>
          <p className="homepage-editorial-hero__description">{homepage.hero.description}</p>
          <div className="homepage-editorial-hero__actions">
            {showPrimaryAction && <Link className="homepage-button homepage-button--primary" to={homepage.hero.primaryDestination}>{homepage.hero.primaryLabel} <ArrowRight aria-hidden="true" size={17} /></Link>}
            {showSecondaryAction && <Link className="homepage-button homepage-button--secondary" to={homepage.hero.secondaryDestination}>{homepage.hero.secondaryLabel}</Link>}
          </div>
        </div></PublicEntranceReveal>
        <PublicEntranceReveal once className="homepage-entrance-group"><HeroTemplateComposition loading={featuredTemplatesLoading} publicTemplateCount={publicTemplateCount} templates={featuredTemplates.slice(0, 3)} /></PublicEntranceReveal>
      </div>
    </section>;
}
