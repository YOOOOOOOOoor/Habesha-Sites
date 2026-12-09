import { Fragment, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, Coffee, Layers3, Store } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { useAuth } from "@/app/providers/AuthProvider";
import { fetchPublicPlanInformation } from "@/features/marketing/publicPlanApi";
import { fetchHomepageContent, fetchPublicHomepageFeaturedTemplates } from "@/features/marketing/homepageApi";
import { fetchPublicVisibleGalleryTemplates } from "@/features/marketing/publicTemplateCatalog";
import { MarketingPricingSection } from "@/features/marketing/MarketingPricingSection";
import { HomepageBusinessCategories, HomepageHeroSection, HomepageTemplatesSection } from "@/features/marketing/HomepageTemplateShowcase";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { HomepageFooter } from "@/features/marketing/HomepageFooter";
import { PublicMarketingNavigation } from "@/features/marketing/PublicMarketingNavigation";
import { handleMarketingAnchorClick } from "@/features/marketing/marketingNavigation";
import { DEFAULT_HOMEPAGE_CONTENT, type CatalogTemplate, type HomepageContent, type ManagedHomepageSectionId, type PublicPlanInformation } from "@habesha/contracts";

const featureIcons=[Store,Layers3,Coffee,Check];

export function HomePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [planInformation, setPlanInformation] = useState<PublicPlanInformation>();
  const [homepage,setHomepage]=useState<HomepageContent>(DEFAULT_HOMEPAGE_CONTENT);
  const [homepageContentReady,setHomepageContentReady]=useState(false);
  const [featuredTemplates, setFeaturedTemplates] = useState<CatalogTemplate[]>([]);
  const [featuredTemplatesLoading, setFeaturedTemplatesLoading] = useState(true);
  const [showcaseTemplates, setShowcaseTemplates] = useState<CatalogTemplate[]>([]);
  const [showcaseTemplatesLoading, setShowcaseTemplatesLoading] = useState(true);
  const [showcaseTemplatesError, setShowcaseTemplatesError] = useState(false);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState("");
  const customerAuth = useCustomerAuth();
  const adminAuth = useAuth();
  const navigationStatus = adminAuth.status === "authenticated" || customerAuth.status === "authenticated"
    ? "authenticated"
    : adminAuth.status === "unauthenticated" && customerAuth.status === "unauthenticated" ? "unauthenticated" : "loading";
  const showCustomerLinks = navigationStatus === "unauthenticated";
  const marketingCustomerStatus = navigationStatus === "authenticated" || navigationStatus === "unauthenticated" ? navigationStatus : "loading";
  useLayoutEffect(() => {
    const state = location.state as { scrollToHomepageSection?: unknown } | null;
    const sectionId = typeof state?.scrollToHomepageSection === "string" ? state.scrollToHomepageSection : undefined;
    if (location.pathname !== "/" || !sectionId) return;
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(sectionId);
      if (section) {
        section.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        section.focus({ preventScroll: true });
      }
      navigate("/", { replace: true, state: null, preventScrollReset: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.key, location.pathname, location.state, navigate]);

  const loadPlanInformation = useCallback((signal?: AbortSignal) => {
    setPlansLoading(true); setPlansError("");
    void fetchPublicPlanInformation(signal).then((information) => { if (!signal?.aborted) setPlanInformation(information); }).catch((error: unknown) => {
      if (!signal?.aborted) setPlansError(error instanceof Error ? error.message : "Plan information could not be loaded.");
    }).finally(() => { if (!signal?.aborted) setPlansLoading(false); });
  }, []);
  useEffect(() => { const controller = new AbortController(); loadPlanInformation(controller.signal); return () => controller.abort(); }, [loadPlanInformation]);
  useEffect(()=>{let active=true;void fetchHomepageContent().then((value)=>{if(active)setHomepage(value);}).catch(()=>undefined).finally(()=>{if(active)setHomepageContentReady(true);});return()=>{active=false;};},[]);
  useEffect(()=>{const controller=new AbortController();void fetchPublicHomepageFeaturedTemplates(controller.signal).then((data)=>setFeaturedTemplates(data.templates)).catch(()=>{if(!controller.signal.aborted)setFeaturedTemplates([]);}).finally(()=>{if(!controller.signal.aborted)setFeaturedTemplatesLoading(false);});return()=>controller.abort();},[]);
  useEffect(()=>{const controller=new AbortController();void fetchPublicVisibleGalleryTemplates(controller.signal).then(setShowcaseTemplates).catch(()=>{if(!controller.signal.aborted){setShowcaseTemplates([]);setShowcaseTemplatesError(true);}}).finally(()=>{if(!controller.signal.aborted)setShowcaseTemplatesLoading(false);});return()=>controller.abort();},[]);

  const sectionContent: Record<ManagedHomepageSectionId, ReactNode> = {
    hero: <HomepageHeroSection featuredTemplates={featuredTemplates} featuredTemplatesLoading={featuredTemplatesLoading} homepage={homepage} publicTemplateCount={showcaseTemplatesLoading||showcaseTemplatesError?undefined:showcaseTemplates.length} sectionLinksReady={homepageContentReady} showCustomerLinks={showCustomerLinks} />,
    categories: <HomepageBusinessCategories templates={showcaseTemplates} />,
    templates: <HomepageTemplatesSection error={showcaseTemplatesError} heading={homepage.examples.heading} loading={showcaseTemplatesLoading} templates={showcaseTemplates} />,
    features: <section className="homepage-editorial-section homepage-benefits" id="features" tabIndex={-1} aria-labelledby="homepage-benefits-title">
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-section-heading">
        <div><p className="homepage-eyebrow">Why Habesha Sites</p><h2 id="homepage-benefits-title">{homepage.features.heading}</h2></div>
        <p className="homepage-benefits__intro">{homepage.features.description}</p>
      </div></PublicEntranceReveal>
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-benefits__grid">
        {homepage.features.items.map(({ number, title, description }, index) => { const Icon = featureIcons[index]!; return (
            <article className="homepage-benefit" key={`${number}-${index}`}>
            <div className="homepage-benefit__top"><span className="homepage-benefit__icon"><Icon aria-hidden="true" size={19} /></span><span>{number}</span></div>
            <h3>{title}</h3><p>{description}</p>
          </article>
        ); })}
      </div></PublicEntranceReveal>
    </section>,
    steps: <section className="homepage-editorial-section homepage-steps" id="how-it-works" tabIndex={-1} aria-labelledby="homepage-steps-title">
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-section-heading homepage-steps__heading">
        <div><p className="homepage-eyebrow">How it works</p><h2 id="homepage-steps-title">{homepage.steps.heading}</h2></div>
        <div className="homepage-steps__intro"><p>{homepage.steps.description}</p>{showCustomerLinks && <Link className="homepage-text-link" to="/customer/register">Get started <ArrowRight aria-hidden="true" size={16} /></Link>}</div>
      </div></PublicEntranceReveal>
      <PublicEntranceReveal once className="homepage-entrance-group" mobileTargetSelector=".homepage-step"><ol className="homepage-steps__grid">
        {homepage.steps.items.map((step, index) => (
          <li className="homepage-step" data-public-entrance="pending" key={`${step.number}-${index}`}>
            <span className="homepage-step__number">{step.number}</span>
            <span className="homepage-step__rule" aria-hidden="true" />
            <h3>{step.title}</h3>
            <p>{step.description}</p>
            <span className="homepage-step__availability"><Check aria-hidden="true" size={13} />{step.availability}</span>
          </li>
        ))}
      </ol></PublicEntranceReveal>
    </section>,
    pricing: <PublicEntranceReveal once className="homepage-entrance-group"><MarketingPricingSection information={planInformation} loading={plansLoading} error={plansError || undefined} onRetry={loadPlanInformation} customerStatus={marketingCustomerStatus} content={homepage.pricing} /></PublicEntranceReveal>,
    faq: <section className="homepage-editorial-section homepage-faq" id="faq" tabIndex={-1} aria-labelledby="faq-heading">
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-section-heading homepage-faq__heading"><div><p className="homepage-eyebrow">Good to know</p><h2 id="faq-heading">{homepage.faq.heading}</h2></div></div></PublicEntranceReveal>
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-faq__list">
        {homepage.faq.items.filter(item => item.enabled).map(({ id, question, answer }) => <HomepageFaqItem answer={answer} id={id} key={id} question={question} />)}
      </div></PublicEntranceReveal>
    </section>,
    contact: <section className="homepage-editorial-section homepage-contact" id="contact" aria-labelledby="contact-heading">
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-contact__copy"><p className="homepage-eyebrow">Contact</p><h2 id="contact-heading">{homepage.contact.heading}</h2><p>{homepage.contact.description}</p></div></PublicEntranceReveal>
      <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-contact__details">
        {homepage.contact.email && <a href={`mailto:${homepage.contact.email}`}><span>Email</span><strong>{homepage.contact.email}</strong><ArrowRight aria-hidden="true" size={16} /></a>}
        {homepage.contact.phone && <a href={`tel:${homepage.contact.phone.replace(/[^+\d]/gu, "")}`}><span>Phone</span><strong>{homepage.contact.phone}</strong><ArrowRight aria-hidden="true" size={16} /></a>}
        {homepage.contact.whatsapp && <a href={`https://wa.me/${homepage.contact.whatsapp.replace(/\D/gu, "")}`} rel="noreferrer" target="_blank"><span>WhatsApp</span><strong>Send a message</strong><ArrowRight aria-hidden="true" size={16} /></a>}
        {homepage.contact.address && <div className="homepage-contact__address"><span>Address</span><strong>{homepage.contact.address}</strong></div>}
        {([ ["Facebook", homepage.contact.facebook], ["Instagram", homepage.contact.instagram], ["Telegram", homepage.contact.telegram], ["LinkedIn", homepage.contact.linkedin] ] as const).filter(([, url]) => url).map(([label, url]) => <a href={url} key={label} rel="noreferrer" target="_blank"><span>Social</span><strong>{label}</strong><ArrowRight aria-hidden="true" size={16} /></a>)}
        {homepage.contact.otherLinks.filter(link => link.url).map(link => <a href={link.url} key={`${link.label}-${link.url}`} rel="noreferrer" target="_blank"><span>More</span><strong>{link.label}</strong><ArrowRight aria-hidden="true" size={16} /></a>)}
      </div></PublicEntranceReveal>
    </section>,
  };

  return (
    <div className="marketing-home min-h-screen overflow-x-clip bg-background text-foreground" onClick={(event) => handleMarketingAnchorClick(event.nativeEvent)}>
      <PublicMarketingNavigation currentPage="home" />
      <main>
        <title>Habesha Sites — Websites for Ethiopian businesses</title>
        <meta name="description" content="Create, customize, preview, and publish a professional business website with Habesha Sites. Choose a design from our growing template collection." />
        <meta property="og:title" content="Habesha Sites — Websites for Ethiopian businesses" />
        <meta property="og:description" content="Create, customize, preview, and publish a professional business website with guided setup." />
        <meta property="og:type" content="website" />
        {homepage.sections.order.map((sectionId) => homepage.sections.visibility[sectionId]
          ? <Fragment key={sectionId}>{sectionContent[sectionId]}</Fragment>
          : null)}

      </main>

      <HomepageFooter homepage={homepage} sectionLinksReady={homepageContentReady} showCustomerLinks={showCustomerLinks} />
    </div>
  );
}

function HomepageFaqItem({ id, question, answer }: { id: string; question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  const answerId = `homepage-faq-answer-${id}`;
  return <article className={`homepage-faq__item${open ? " homepage-faq__item--open" : ""}`}>
    <h3><button aria-controls={answerId} aria-expanded={open} className="homepage-faq__trigger" onClick={() => setOpen((value) => !value)} type="button"><span>{question}</span><span aria-hidden="true">+</span></button></h3>
    <div aria-hidden={!open} className="homepage-faq__answer" id={answerId}>
      <div className="homepage-faq__answer-inner"><p>{answer}</p></div>
    </div>
  </article>;
}
