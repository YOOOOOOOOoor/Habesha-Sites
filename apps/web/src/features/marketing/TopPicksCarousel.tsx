import { useState } from "react";
import { ArrowLeft, ArrowRight, MoveUpRight } from "lucide-react";
import { Link } from "react-router";
import type { CatalogTemplate } from "@habesha/contracts";
import { templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";

const categoryNames: Record<string, string> = {
  restaurant: "Restaurant",
  "cafe-bakery": "Cafe & Bakery",
};

export function TopPicksCarousel({ templates, loading = false, error }: { templates: readonly CatalogTemplate[]; loading?: boolean; error?: string }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const topPicks = templates.slice(0, 3);
  if (loading) return <section aria-label="Top Picks" aria-busy="true" className="template-top-picks template-top-picks--status">
    <div className="template-top-picks__heading"><p className="template-gallery-eyebrow">Top Picks</p><span className="template-top-picks__skeleton-line template-top-picks__skeleton-line--short" /></div>
    <div className="template-top-picks__skeleton-preview"><span /><span /><span /></div>
    <div className="template-top-picks__skeleton-details"><span /><span /></div>
    <span className="sr-only" role="status">Loading Featured templates.</span>
  </section>;
  if (error) return <section aria-label="Top Picks" className="template-top-picks template-top-picks--status" role="alert">
    <div className="template-top-picks__heading"><p className="template-gallery-eyebrow">Top Picks</p></div>
    <p className="template-top-picks__status-copy">Featured templates could not be loaded. {error}</p>
  </section>;
  if (topPicks.length === 0) return <section aria-label="Top Picks" className="template-top-picks template-top-picks--status" role="status">
    <div className="template-top-picks__heading"><p className="template-gallery-eyebrow">Top Picks</p></div>
    <p className="template-top-picks__status-copy">Featured templates will appear here when available.</p>
  </section>;
  const currentIndex = activeIndex % topPicks.length;
  const template = topPicks[currentIndex]!;
  const showPick = (index: number) => setActiveIndex((index + topPicks.length) % topPicks.length);

  return <section aria-label="Top Picks" aria-roledescription="carousel" className="template-top-picks">
    <div className="template-top-picks__heading"><p className="template-gallery-eyebrow">Top Picks</p><span>{String(currentIndex + 1).padStart(2, "0")} / {String(topPicks.length).padStart(2, "0")}</span></div>
    <div aria-atomic="true" aria-live="polite" className="template-top-picks__slide-wrap">
      <article aria-label={`${template.displayName}, ${categoryNames[template.category] ?? template.category}`} aria-roledescription="slide" className="template-top-picks__slide" key={template.id}>
        <div className="template-top-picks__preview"><LiveTemplatePreview isolateRestaurant={template.category === "restaurant"} template={template} /></div>
        <div className="template-top-picks__details">
          <div><span>{categoryNames[template.category] ?? template.category}</span><h2>{template.displayName}</h2></div>
          <Link aria-label={`Preview ${template.displayName}`} className="template-top-picks__preview-link" to={templatePreviewPath(template)}>Preview <MoveUpRight aria-hidden="true" size={16} /></Link>
        </div>
      </article>
    </div>
    <div className="template-top-picks__controls">
      <div className="template-top-picks__dots" aria-label="Choose a Top Pick">
        {topPicks.map((pick, index) => <button aria-label={`Show ${pick.displayName}`} aria-pressed={currentIndex === index} className="template-top-picks__dot" key={pick.id} onClick={() => showPick(index)} type="button" />)}
      </div>
      <div className="template-top-picks__arrows">
        <button aria-label="Previous Top Pick" onClick={() => showPick(activeIndex - 1)} type="button"><ArrowLeft aria-hidden="true" size={17} /></button>
        <button aria-label="Next Top Pick" onClick={() => showPick(activeIndex + 1)} type="button"><ArrowRight aria-hidden="true" size={17} /></button>
      </div>
    </div>
  </section>;
}
