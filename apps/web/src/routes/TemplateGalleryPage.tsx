import { useEffect, useRef, useState } from "react";
import { ArrowRight, LayoutGrid, MoveUpRight } from "lucide-react";
import { Link } from "react-router";
import { DEFAULT_HOMEPAGE_CONTENT, type CatalogTemplate, type HomepageContent, type TemplateCategory } from "@habesha/contracts";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { useAuth } from "@/app/providers/AuthProvider";
import { templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";
import { TemplateCardImage, templateCardImage } from "@/templates/templateCardImages";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { TopPicksCarousel } from "@/features/marketing/TopPicksCarousel";
import { HomepageFooter } from "@/features/marketing/HomepageFooter";
import { fetchPublicVisibleGalleryTemplates } from "@/features/marketing/publicTemplateCatalog";
import { fetchHomepageContent, fetchPublicHomepageFeaturedTemplates } from "@/features/marketing/homepageApi";
import "@/styles/templateGallery.css";

const categoryOptions: ReadonlyArray<{ id: TemplateCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "restaurant", label: "Restaurant" },
  { id: "cafe-bakery", label: "Cafe & Bakery" },
  { id: "personal", label: "Personal" },
  { id: "furniture-interior", label: "Furniture & Interior" },
  { id: "business-services", label: "Business & Services" },
  { id: "e-commerce", label: "E-commerce" },
];

const categoryLabels: Record<TemplateCategory, string> = {
  restaurant: "Restaurant",
  "cafe-bakery": "Cafe & Bakery",
  personal: "Personal",
  "furniture-interior": "Furniture & Interior",
  "business-services": "Business & Services",
  "e-commerce": "E-commerce",
};

function TemplateCard({ template, entering }: { template: CatalogTemplate; entering: boolean }) {
  const cardImage = templateCardImage(template);
  return <article className={`template-gallery-card${entering ? " template-gallery-card--entering" : ""}`}>
    <div className="template-gallery-card__preview-link">
      <div className="template-gallery-preview">
        {cardImage ? <TemplateCardImage image={cardImage} /> : <LiveTemplatePreview isolateRestaurant={template.category === "restaurant"} template={template} />}
        <Link aria-label={`Preview ${template.displayName}`} className="template-gallery-preview__link" rel="noopener noreferrer" target="_blank" to={templatePreviewPath(template)}><span className="template-gallery-preview__badge"><LayoutGrid aria-hidden="true" size={12} /> Preview <MoveUpRight aria-hidden="true" size={13} /></span></Link>
      </div>
    </div>
    <div className="template-gallery-card__body">
      <div className="template-gallery-card__meta">
        <span className="template-gallery-card__category">{categoryLabels[template.category]}</span>
        <MoveUpRight aria-hidden="true" className="template-gallery-card__mark" size={17} />
      </div>
      <h2>{template.displayName}</h2>
      <p>{template.description}</p>
      <Link className="template-gallery-card__action" rel="noopener noreferrer" target="_blank" to={templatePreviewPath(template)}>
        Preview <ArrowRight aria-hidden="true" size={16} />
      </Link>
    </div>
  </article>;
}

export function TemplateGalleryPage() {
  const [homepage, setHomepage] = useState<HomepageContent>(DEFAULT_HOMEPAGE_CONTENT);
  const [selectedCategory, setSelectedCategory] = useState<TemplateCategory | "all">("all");
  const [displayedCategory, setDisplayedCategory] = useState<TemplateCategory | "all">("all");
  const [transitionPhase, setTransitionPhase] = useState<"idle" | "leaving" | "entering">("idle");
  const [publicTemplates, setPublicTemplates] = useState<CatalogTemplate[]>([]);
  const [featuredTemplates, setFeaturedTemplates] = useState<CatalogTemplate[]>([]);
  const [featuredLoading, setFeaturedLoading] = useState(true);
  const [featuredError, setFeaturedError] = useState<string>();
  const [visibilityLoading, setVisibilityLoading] = useState(true);
  const [visibilityError, setVisibilityError] = useState<string>();
  const timers = useRef<number[]>([]);
  const customerAuth = useCustomerAuth();
  const adminAuth = useAuth();
  const navigationStatus = adminAuth.status === "authenticated" || customerAuth.status === "authenticated"
    ? "authenticated"
    : adminAuth.status === "unauthenticated" && customerAuth.status === "unauthenticated" ? "unauthenticated" : "loading";
  const showCustomerLinks = navigationStatus === "unauthenticated";
  const visibleTemplates = publicTemplates.filter((template) =>
    displayedCategory === "all" || template.category === displayedCategory,
  );

  useEffect(() => () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    let active = true;
    void fetchHomepageContent().then((content) => { if (active) setHomepage(content); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicVisibleGalleryTemplates(controller.signal)
      .then(setPublicTemplates)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setVisibilityError(error instanceof Error ? error.message : "Template visibility could not be checked.");
      })
      .finally(() => { if (!controller.signal.aborted) setVisibilityLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicHomepageFeaturedTemplates(controller.signal).then((data) => setFeaturedTemplates(data.templates)).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setFeaturedTemplates([]);
        setFeaturedError(error instanceof Error ? error.message : "Featured templates could not be loaded.");
      }
    }).finally(() => { if (!controller.signal.aborted) setFeaturedLoading(false); });
    return () => controller.abort();
  }, []);

  const selectCategory = (category: TemplateCategory | "all") => {
    if (category === selectedCategory) return;
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setSelectedCategory(category);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplayedCategory(category);
      setTransitionPhase("idle");
      return;
    }
    setTransitionPhase("leaving");
    timers.current.push(window.setTimeout(() => {
      setDisplayedCategory(category);
      setTransitionPhase("entering");
      timers.current.push(window.setTimeout(() => setTransitionPhase("idle"), 430));
    }, 150));
  };

  return <div className="template-gallery marketing-home min-h-screen overflow-x-clip bg-background text-foreground">
    <main>
      <title>Template Gallery | Ethio Sites</title>
      <meta name="description" content="Explore the Ethio Sites restaurant, cafe, and bakery website template collection." />
      <section className="template-gallery-hero" aria-labelledby="template-gallery-title">
        <PublicEntranceReveal className="template-gallery-entrance"><div className="template-gallery-hero__inner">
          <div className="template-gallery-hero__copy">
            <h1 id="template-gallery-title">A website that feels<br /><em>like your business.</em></h1>
            <p className="template-gallery-hero__intro">Explore a collection of considered starting points, made to bring your story, your work, and your welcome online.</p>
            <div className="template-gallery-hero__note"><span>01</span> Choose a style. Make it yours.</div>
          </div>
          <TopPicksCarousel error={featuredError} loading={featuredLoading} templates={featuredTemplates} />
        </div></PublicEntranceReveal>
        <div className="template-gallery-hero__orb" aria-hidden="true"><span>H</span></div>
      </section>

      <PublicEntranceReveal once className="template-gallery-entrance"><section className="template-gallery-library" aria-labelledby="template-gallery-library-title">
        <div className="template-gallery-library__heading">
          <div>
            <p className="template-gallery-eyebrow">The collection</p>
            <h2 id="template-gallery-library-title">Find your starting point</h2>
          </div>
          <p className="template-gallery-count" aria-live="polite">{visibilityLoading ? "Checking availability…" : visibilityError ? "Templates unavailable" : `${visibleTemplates.length} ${visibleTemplates.length === 1 ? "design" : "designs"}`}</p>
        </div>

        <div className="template-gallery-filters" role="group" aria-label="Filter templates by category">
          {categoryOptions.map((option) => <button
            aria-pressed={selectedCategory === option.id}
            className="template-gallery-filter"
            key={option.id}
            onClick={() => selectCategory(option.id)}
            type="button"
          >{option.label}</button>)}
        </div>

        {visibilityLoading ? <p className="template-gallery-empty" role="status">Checking publicly available templates…</p> : visibilityError ? <p className="template-gallery-empty" role="alert">{visibilityError}</p> : visibleTemplates.length > 0 ? <div
          className={`template-gallery-grid template-gallery-grid--${transitionPhase}`}
          aria-live="polite"
          aria-busy={transitionPhase !== "idle"}
        >
          {visibleTemplates.map((template) => <TemplateCard entering={transitionPhase === "entering"} key={template.id} template={template} />)}
        </div> : <div className="template-gallery-empty" role="status">
          <span className="template-gallery-empty__ornament" aria-hidden="true">✳</span>
          <h3>More good things are on the way.</h3>
          <p>We’re preparing thoughtful starting points for this category. In the meantime, explore the designs already in the collection.</p>
          <button className="template-gallery-empty__link" onClick={() => selectCategory("all")} type="button">Browse all templates <ArrowRight aria-hidden="true" size={15} /></button>
        </div>}
      </section></PublicEntranceReveal>
    </main>

    <HomepageFooter homepage={homepage} showCustomerLinks={showCustomerLinks} />
  </div>;
}
