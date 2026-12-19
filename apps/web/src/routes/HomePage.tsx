import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { DEFAULT_HOMEPAGE_CONTENT, resolveHomepageContent, type CatalogTemplate, type HomepageContent, type PublicPlanInformation, type ResolvedHomepageContent, type WebsiteTypePrices } from "@habesha/contracts";
import { fetchPublicPlanInformation, fetchPublicWebsiteTypePrices } from "@/features/marketing/publicPlanApi";
import { fetchHomepageContent, fetchPublicHomepageFeaturedTemplates } from "@/features/marketing/homepageApi";
import { fetchPublicHomepageTemplates, resolveFeaturedCards } from "@/features/marketing/home/featuredTemplates";
import { handleMarketingAnchorClick, homepageLocationAfterSectionScroll } from "@/features/marketing/marketingNavigation";
import { MarketingSiteHeader, useMarketingAccountStatus } from "@/features/marketing/home/MarketingSiteHeader";
import { MarketingSiteFooter } from "@/features/marketing/home/MarketingSiteFooter";
import { HomeHero } from "@/features/marketing/home/HomeHero";
import { HomeTemplates } from "@/features/marketing/home/HomeTemplates";
import { HomeStory } from "@/features/marketing/home/HomeStory";
import { HomeCategoryBand, HomeContact, HomeCta, HomeFaq, HomeFeatures, HomeTrust } from "@/features/marketing/home/HomeSections";
import { HomePricing } from "@/features/marketing/home/HomePricing";
import { HomeMobileCta } from "@/features/marketing/home/HomeMobileCta";
import { useHomeMotion } from "@/features/marketing/home/useHomeMotion";
import "@/styles/marketingHome.css";

const PAGE_TITLE = "Ethio Sites — Websites for Ethiopian businesses";
const PAGE_DESCRIPTION = "Create, preview and publish a professional business website with Ethio Sites. Start from a designed template, add your menu and photos, and publish when you are ready.";

/** Account routes make no sense to someone already signed in, so buttons that lead there are left out. */
const isAccountRoute = (destination: string) => destination === "/register" || destination === "/login";
/** In-page destinations need their section to be shown. */
const SECTION_FOR_DESTINATION: Readonly<Record<string, keyof ResolvedHomepageContent["sections"]["visibility"]>> = {
  "#home": "hero", "#templates": "templates", "#examples": "templates", "#how-it-works": "steps", "#features": "features", "#pricing": "pricing", "#faq": "faq", "#contact": "contact",
};

/**
 * The public homepage. `previewContent` renders unpublished content instead of the published homepage:
 * the Home page editor's preview uses it, and nothing else does.
 */
export function HomePage({ previewContent }: { previewContent?: HomepageContent } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const [publishedContent, setPublishedContent] = useState<HomepageContent>(DEFAULT_HOMEPAGE_CONTENT);
  const savedContent = previewContent ?? publishedContent;
  const isPreview = previewContent !== undefined;
  const [planInformation, setPlanInformation] = useState<PublicPlanInformation>();
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState("");
  const [websiteTypePrices, setWebsiteTypePrices] = useState<WebsiteTypePrices[]>();
  const [libraryFeatured, setLibraryFeatured] = useState<{ templates?: CatalogTemplate[]; error: boolean }>({ error: false });
  const [publicTemplates, setPublicTemplates] = useState<{ templates?: CatalogTemplate[]; error: boolean }>({ error: false });
  const { status: accountStatus } = useMarketingAccountStatus();
  const content = useMemo(() => resolveHomepageContent(savedContent), [savedContent]);

  useEffect(() => {
    const controller = new AbortController();
    if (!isPreview) void fetchHomepageContent(controller.signal).then(setPublishedContent).catch(() => undefined);
    // Content saved before the Home page editor names no templates: the Template Library's Featured marks apply.
    void fetchPublicHomepageFeaturedTemplates(controller.signal, { limit: Number.POSITIVE_INFINITY })
      .then((data) => setLibraryFeatured({ templates: data.templates, error: false }))
      .catch(() => { if (!controller.signal.aborted) setLibraryFeatured({ templates: [], error: true }); });
    void fetchPublicHomepageTemplates(controller.signal)
      .then((templates) => setPublicTemplates({ templates, error: false }))
      .catch(() => { if (!controller.signal.aborted) setPublicTemplates({ templates: [], error: true }); });
    return () => controller.abort();
  }, [isPreview]);
  const visibleIds = useMemo(() => publicTemplates.templates && new Set(publicTemplates.templates.map((template) => template.id)), [publicTemplates.templates]);
  const cards = useMemo(() => resolveFeaturedCards(savedContent, publicTemplates.templates, libraryFeatured.templates), [savedContent, publicTemplates.templates, libraryFeatured.templates]);
  const cardsError = savedContent.featuredTemplates ? publicTemplates.error : libraryFeatured.error;
  const loadPlans = useCallback((signal?: AbortSignal) => {
    setPlansLoading(true); setPlansError("");
    void fetchPublicPlanInformation(signal)
      .then((information) => { if (!signal?.aborted) setPlanInformation(information); })
      .catch((error: unknown) => { if (!signal?.aborted) setPlansError(error instanceof Error ? error.message : "Plan information could not be loaded."); })
      .finally(() => { if (!signal?.aborted) setPlansLoading(false); });
    // Prices by website type are optional: without them the default prices show, with no type picker.
    void fetchPublicWebsiteTypePrices(signal)
      .then((data) => { if (!signal?.aborted) setWebsiteTypePrices(data.types); })
      .catch(() => undefined);
  }, []);
  useEffect(() => { const controller = new AbortController(); loadPlans(controller.signal); return () => controller.abort(); }, [loadPlans]);

  // Links arrive with router state (Templates links) or as /#section: scroll there once rendered. Afterwards
  // the state is cleared, and a #templates hash (from the /templates redirect or a direct visit) is removed,
  // by replacing the current history entry, so the address bar shows "/" with any query string.
  useLayoutEffect(() => {
    const state = location.state as { scrollToHomepageSection?: unknown } | null;
    const fromState = typeof state?.scrollToHomepageSection === "string" ? state.scrollToHomepageSection : undefined;
    const sectionId = fromState ?? (location.hash ? decodeURIComponent(location.hash.slice(1)) : undefined);
    if (isPreview || location.pathname !== "/" || !sectionId) return;
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(sectionId === "examples" ? "templates" : sectionId);
      if (section) {
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        section.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
        section.focus({ preventScroll: true });
      }
      const cleanLocation = homepageLocationAfterSectionScroll({ search: location.search, hash: location.hash, fromState: fromState !== undefined });
      if (cleanLocation) navigate(cleanLocation, { replace: true, state: null, preventScrollReset: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isPreview, location.key, location.pathname, location.search, location.hash, location.state, navigate]);

  const visibility = content.sections.visibility;
  const signedIn = accountStatus === "authenticated";
  // Account buttons appear once the session check says nobody is signed in. The hero's buttons are the
  // exception: they stay through the check so the first screen does not shift for signed-out visitors.
  const destinationShown = (destination: string) => {
    if (isAccountRoute(destination)) return accountStatus === "unauthenticated";
    const section = SECTION_FOR_DESTINATION[destination];
    return !section || visibility[section];
  };
  const heroDestinationShown = (destination: string) => isAccountRoute(destination) ? !signedIn : destinationShown(destination);
  const contactShown = visibility.contact && Boolean(content.contact.email || content.contact.phone || content.contact.whatsapp || content.contact.address || content.contact.facebook || content.contact.instagram || content.contact.telegram || content.contact.linkedin || content.contact.otherLinks.some((link) => link.url));
  const layoutKey = [visibility.hero, visibility.steps, visibility.features, visibility.trust, visibility.cta, cards?.length ?? -1].join("|");
  useHomeMotion(rootRef, layoutKey);

  return <div className="lp-home" onClick={(event) => handleMarketingAnchorClick(event.nativeEvent)} ref={rootRef}>
    {!isPreview && <>
      <title>{PAGE_TITLE}</title>
      <meta content={PAGE_DESCRIPTION} name="description" />
      <meta content={PAGE_TITLE} property="og:title" />
      <meta content={PAGE_DESCRIPTION} property="og:description" />
      <meta content="website" property="og:type" />
      <meta content="Ethio Sites" property="og:site_name" />
    </>}
    <a className="lp-sr-only lp-skip" href="#main">Skip to content</a>
    <MarketingSiteHeader onHomepage solid={!visibility.hero} visibility={visibility} />
    <main id="main" tabIndex={-1}>
      {visibility.hero && <HomeHero demoSlug={content.steps.demo.business.slug} hero={content.hero} isShown={heroDestinationShown} visibleIds={visibleIds} />}
      {visibility.categories && <HomeCategoryBand band={content.categoryBand} />}
      {visibility.templates && <HomeTemplates cards={cards ?? []} content={content.examples} error={cardsError} loading={cards === undefined} />}
      {visibility.steps && <HomeStory steps={content.steps} visibleIds={visibleIds} />}
      {visibility.features && <HomeFeatures features={content.features} visibleIds={visibleIds} />}
      {visibility.pricing && <HomePricing accountStatus={accountStatus} content={content.pricing} error={plansError || undefined} information={planInformation} loading={plansLoading} onRetry={() => loadPlans()} websiteTypes={websiteTypePrices} />}
      {visibility.trust && <HomeTrust trust={content.trust} />}
      {visibility.faq && <HomeFaq faq={content.faq} showSupportLink={accountStatus !== "loading"} />}
      {contactShown && <HomeContact contact={content.contact} />}
      {visibility.cta && <HomeCta cta={content.cta} hero={content.hero} isShown={destinationShown} />}
    </main>
    <MarketingSiteFooter accountStatus={accountStatus} contact={content.contact} footer={{ ...content.footer, links: content.footer.links.filter((link) => destinationShown(link.destination)) }} onHomepage visibility={visibility} />
    <HomeMobileCta hero={content.hero} isShown={heroDestinationShown} layoutKey={layoutKey} />
  </div>;
}
