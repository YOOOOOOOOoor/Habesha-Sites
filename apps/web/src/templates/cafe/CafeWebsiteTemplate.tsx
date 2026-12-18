import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { CafeWebsiteAnyContent, CafeWebsiteContentV3 } from "@habesha/contracts";
import { parseMenuItemRouteKey, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { ProductPublicPage } from "./ProductPublicPage";
import { FeaturedMenuItems } from "./FeaturedMenuItems";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { CafePublicFooter } from "./CafePublicFooter";
import { ReferenceCafeRendererAdapter, isReferenceRoute } from "./referenceCafeAdapter";
import { PublicRatingSummariesProvider } from "@/features/customer/PublicRatingSummaries";
import type { PublicRatingSummaries } from "@habesha/contracts";
import type { GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { PublicPlatformBrandingProvider } from "./platformBranding";
import { PublicLocationMap } from "./PublicLocationMap";
import { isCafeOriginalColorPalette } from "./builtInCafeContent";
import { SignatureCafeHome } from "./SignatureCafeHome";
import { SignatureCafeMenu, SignatureCafeMenuItem } from "./SignatureCafeMenu";

const weekdayOrder = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

function cafeV3Navigation(content: CafeWebsiteContentV3, basePath: string) {
  const pages = new Map(content.pages.map((page) => [page.id, page]));
  const configured = [...content.navigation]
    .map((entry, index) => ({ entry, index }))
    .sort((left, right) => left.entry.order - right.entry.order || left.index - right.index)
    .flatMap(({ entry }) => {
      if (!entry.visible) return [];
      const page = pages.get(entry.pageId);
      if (!page?.publiclyAccessible || !page.visibleInNavigation) return [];
      let href = page.slug ? `${basePath}/${page.slug}` : basePath;
      if (entry.destinationType === "section") {
        const section = page.sections.find((item) => item.id === entry.sectionId && item.visible);
        if (!section) return [];
        href += `#${encodeURIComponent(section.id)}`;
      }
      return [{ href, label: entry.label.trim() || page.navLabel || page.title }];
    });
  if (content.navigation.length) return configured;

  const fallback = [
    { href: basePath, label: "Home" },
    { href: `${basePath}/menu`, label: "Menu" },
    ...(content.featuredMenu.enabled ? [{ href: `${basePath}#featured-menu`, label: "Featured" }] : []),
    ...(["about", "gallery", "contact"] as const).flatMap((type) => {
      const section = content.presentation.sections.find((item) => item.type === type && item.visible);
      return section ? [{ href: `${basePath}#${type === "contact" ? "contacts" : type}`, label: section.navLabel || section.title }] : [];
    }),
    ...(content.productCatalog.showInNavigation ? [{ href: `${basePath}/products`, label: content.productCatalog.title }] : []),
  ];
  const existing = new Set(fallback.map((item) => item.href));
  for (const page of content.pages) {
    if (page.slug && page.publiclyAccessible && page.visibleInNavigation) {
      const href = `${basePath}/${page.slug}`;
      if (!existing.has(href)) { fallback.push({ href, label: page.navLabel || page.title }); existing.add(href); }
    }
  }
  return fallback;
}

/** Signature (modern-editorial) renders its own pages. Generated designs and v1 content keep their renderers. */
function isSignatureDesign(content: CafeWebsiteAnyContent, generatedDesignConfig?: GeneratedTemplateDesignConfig): content is Exclude<CafeWebsiteAnyContent, { templateVersion: "1" }> {
  return !generatedDesignConfig && content.templateVersion !== "1" && content.presentation.design === "modern-editorial";
}

function isSignatureHomeRoute(routePath: string, basePath: string) {
  const pathname = new URL(routePath, "https://habesha.invalid").pathname.replace(/\/+$/u, "");
  return pathname === basePath || pathname === "";
}

/** The Signature menu routes: `/menu` (with an optional `?category=`) and `/menu/<itemKey>`. */
function signatureMenuRoute(routePath: string, basePath: string): { page: "menu" } | { page: "item"; key: string } | undefined {
  const pathname = new URL(routePath, "https://habesha.invalid").pathname.replace(/\/+$/u, "");
  const relative = pathname.startsWith(`${basePath}/`) || pathname === basePath ? pathname.slice(basePath.length) : pathname;
  if (relative === "/menu") return { page: "menu" };
  if (relative.startsWith("/menu/")) return { page: "item", key: relative.slice("/menu/".length) };
  return undefined;
}

function brandColorStyle(content: CafeWebsiteAnyContent): CSSProperties | undefined {
  if (content.templateVersion === "1" || !content.presentation.brandColors) return undefined;
  if (content.templateVersion === "3" && isCafeOriginalColorPalette(content)) return undefined;
  const colors = content.presentation.brandColors;
  return {
    "--cafe-brand-primary": colors.primary, "--cafe-brand-secondary": colors.secondary,
    "--cafe-brand-background": colors.background, "--cafe-brand-text": colors.text,
    "--cafe-brand-deep": `color-mix(in srgb, ${colors.primary} 70%, #101d17)`,
    "--cafe-brand-paper": `color-mix(in srgb, ${colors.background} 92%, white)`,
    "--cafe-brand-surface": `color-mix(in srgb, ${colors.background} 92%, white)`,
    "--cafe-brand-border": `color-mix(in srgb, ${colors.text} 18%, ${colors.background})`,
    "--cafe-brand-muted": `color-mix(in srgb, ${colors.text} 68%, ${colors.background})`,
    "--cafe-brand-dark-primary": `color-mix(in srgb, ${colors.primary} 72%, #111713)`,
    "--cafe-brand-dark-secondary": `color-mix(in srgb, ${colors.secondary} 78%, white)`,
    "--cafe-brand-dark-background": `color-mix(in srgb, ${colors.background} 12%, #101713)`,
    "--cafe-brand-dark-paper": `color-mix(in srgb, color-mix(in srgb, ${colors.background} 12%, #101713) 55%, #252a27)`,
    "--cafe-brand-dark-text": `color-mix(in srgb, ${colors.text} 18%, white)`,
    "--cafe-brand-dark-muted": `color-mix(in srgb, ${colors.text} 48%, ${colors.background})`,
    "--cafe-brand-dark-border": `color-mix(in srgb, ${colors.text} 22%, transparent)`,
  } as CSSProperties;
}

function generatedReviewStyle(config?: GeneratedTemplateDesignConfig): CSSProperties | undefined {
  if (!config) return undefined;
  const fontFamily: Record<GeneratedTemplateDesignConfig["typography"]["preset"], string> = {
    "editorial-serif": '"Fraunces", Georgia, serif', "classic-bistro": '"Playfair Display", Georgia, serif',
    "modern-geometric": '"Plus Jakarta Sans", sans-serif', "refined-heritage": '"Cormorant Garamond", Georgia, serif',
  };
  return {
    "--cafe-gen-primary": config.palette.primary, "--cafe-gen-accent": config.palette.accent,
    "--cafe-gen-background": config.palette.background, "--cafe-gen-surface": config.palette.surface,
    "--cafe-gen-text": config.palette.text, "--cafe-gen-muted": config.palette.mutedText,
    "--cafe-gen-border": config.palette.border,
    "--cafe-gen-radius": config.cards.radius === "sharp" ? "2px" : config.cards.radius === "soft" ? "20px" : "12px",
    "--cafe-gen-font-family": fontFamily[config.typography.preset],
  } as CSSProperties;
}

function CafeWebsiteTemplateContent({ content, mediaBasePath, routePath = "/", onNavigate, viewportWidth, previewWindow, publicReviews, previewReviews, generatedDesignConfig }: { content: CafeWebsiteAnyContent; mediaBasePath?: string; routePath?: string; onNavigate?: (path: string) => void; viewportWidth?: number; previewWindow?: Window; publicReviews?: ReactNode; previewReviews?: ReactNode; generatedDesignConfig?: GeneratedTemplateDesignConfig }) {
  const visible = content.presentation.visibleSections;
  const categories = content.menu?.categories ?? [];
  const populatedCategories = useMemo(() => categories.filter((category) => category.items.length > 0), [categories]);
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const [failedGalleryImages, setFailedGalleryImages] = useState<Set<string>>(() => new Set());
  useEffect(() => setHeroImageFailed(false), [content.hero.imageUrl]);

  const about = content.about;
  const contact = content.contact;
  const address = contact?.address;
  const formattedAddress = address ? [address.street, address.locality, address.region, address.country].filter((part) => part?.trim()).join(", ") : "";
  const galleryImages = (content.gallery?.images ?? []).filter((image) => !failedGalleryImages.has(image.id));
  const hasFeaturedItems = Boolean(content.featuredMenu.enabled && content.menu?.categories.some((category) => category.items.some((item) => item.featured)));
  const mapAddress = contact?.mapAddress?.trim() || formattedAddress;
  const hasMap = Boolean(contact?.mapEnabled && contact.mapCoordinates);
  const hasContact = Boolean(formattedAddress || contact?.phone || contact?.email || contact?.mapUrl || hasMap || contact?.openingHours?.length || contact?.socialLinks?.length);
  const isV2 = content.templateVersion !== "1";
  const v3 = content.templateVersion === "3" ? content : undefined;
  const sectionVisible = (kind: "hero" | "menu" | "about" | "gallery" | "contact") => {
    if (kind === "hero") return true;
    if (!isV2) return visible[kind];
    const type = ({ hero: "home", menu: "menu", about: "about", gallery: "gallery", contact: "contact" } as const)[kind];
    return content.presentation.sections.find((section) => section.type === type)?.visible ?? visible[kind];
  };
  const rendered = {
    hero: sectionVisible("hero"),
    featured: hasFeaturedItems,
    menu: sectionVisible("menu") && populatedCategories.length > 0,
    about: sectionVisible("about") && Boolean(about && (about.story.trim() || about.imageUrl || about.details?.some((detail) => detail.trim()))),
    gallery: sectionVisible("gallery") && galleryImages.length > 0,
    contact: sectionVisible("contact") && Boolean(contact && hasContact),
  };
  const basePath = `/site/${content.slug}`;
  const legacyNavigation = [
    { href: basePath, label: "Home" },
    { href: `${basePath}/menu`, label: "Menu" },
    ...(content.featuredMenu.enabled ? [{ href: `${basePath}#featured-menu`, label: "Featured" }] : []),
    ...(rendered.about ? [{ href: `${basePath}#about`, label: "About" }] : []),
    ...(rendered.gallery ? [{ href: `${basePath}#gallery`, label: "Gallery" }] : []),
    ...(rendered.contact || sectionVisible("contact") ? [{ href: `${basePath}#contacts`, label: "Contact" }] : []),
  ];
  const navigation = content.templateVersion === "3" ? cafeV3Navigation(content, basePath) : legacyNavigation;
  const hasHeroActions = Boolean(content.hero.primaryActionLabel?.trim() || content.hero.secondaryActionLabel?.trim());
  const phoneHref = contact?.phone?.replace(/[^+\d]/gu, "");
  const imageSource = (value: string) => value.startsWith("/media/") && mediaBasePath ? `${mediaBasePath}${value.slice("/media".length)}` : value;
  const sectionOrder = (id: string) => isV2 ? { order: content.presentation.sections.findIndex((section) => section.id === id) + 1 } : undefined;

  // Signature menu pages come before the shared menu renderer below, which every other design keeps.
  if (isSignatureDesign(content, generatedDesignConfig)) {
    const menuRoute = signatureMenuRoute(routePath, basePath);
    if (menuRoute) {
      const signatureContent = content.templateVersion === "3" ? content : upgradeCafeWebsiteContentV2(content);
      const shared = { content: signatureContent, navigation: cafeV3Navigation(signatureContent, basePath), mediaBasePath, previewWindow, brandStyle: brandColorStyle(content) };
      if (menuRoute.page === "item") {
        const ids = parseMenuItemRouteKey(menuRoute.key);
        const category = ids ? signatureContent.menu?.categories.find((entry) => entry.id === ids[0]) : undefined;
        const item = ids ? category?.items.find((entry) => entry.id === ids[1]) : undefined;
        if (category && item) return <SignatureCafeMenuItem {...shared} category={category} item={item} publicReviews={publicReviews} previewReviews={previewReviews} />;
        return <SignatureCafeMenu {...shared} routePath={routePath} missingItem />;
      }
      return <SignatureCafeMenu {...shared} routePath={routePath} />;
    }
  }

  if (v3) {
    const location = new URL(routePath, "https://habesha.invalid");
    const basePath = `/site/${v3.slug}`;
    const relativePath = location.pathname.startsWith(basePath) ? location.pathname.slice(basePath.length) || "/" : location.pathname;
    if (relativePath.startsWith("/products")) return <div className={`cafe-site cafe-site--${v3.presentation.theme} cafe-site--v2 cafe-design--${v3.presentation.design} cafe-palette--${v3.presentation.palette}`} data-color-palette={isCafeOriginalColorPalette(v3) ? "original" : "custom"} data-mode={generatedDesignConfig?.globalStyle.mode ?? v3.presentation.mode} data-font={v3.presentation.font} style={{ ...brandColorStyle(v3), ...generatedReviewStyle(generatedDesignConfig) }}><ProductPublicPage content={v3} path={`${relativePath}${location.search}`} basePath={basePath} publicReviews={publicReviews} previewReviews={previewReviews} /><CafePublicFooter content={v3} basePath={basePath} /></div>;
    if (relativePath === "/menu" || relativePath.startsWith("/menu/")) return <ReferenceCafeRendererAdapter content={content} mediaBasePath={mediaBasePath} routePath={routePath} onNavigate={onNavigate} viewportWidth={viewportWidth} previewWindow={previewWindow} publicReviews={publicReviews} previewReviews={previewReviews} generatedDesignConfig={generatedDesignConfig} />;
    if (relativePath !== "/") {
      const page = v3.pages.find((entry) => entry.slug === relativePath.replace(/^\/+|\/+$/gu, "") && entry.publiclyAccessible);
      if (!page) return <div className={`cafe-site cafe-site--${v3.presentation.theme} cafe-site--v2 cafe-design--${v3.presentation.design} cafe-palette--${v3.presentation.palette}`} data-color-palette={isCafeOriginalColorPalette(v3) ? "original" : "custom"} data-mode={v3.presentation.mode} data-font={v3.presentation.font} style={brandColorStyle(v3)}><header className="cafe-hero cafe-page-header"><a className="cafe-wordmark" href={basePath}>{v3.businessName}</a><nav className="cafe-nav" aria-label="Main navigation">{navigation.map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}</nav></header><main className="product-page custom-page"><nav className="product-breadcrumbs" aria-label="Breadcrumb"><a href={basePath}>Home</a><span> / </span><span>Page not found</span></nav><h1>Page not found</h1><p>This page is not part of the demonstration website.</p><a href={`${basePath}/menu`}>Browse the menu</a></main><CafePublicFooter content={v3} basePath={basePath} /></div>;
      return <div className={`cafe-site cafe-site--${v3.presentation.theme} cafe-site--v2 cafe-design--${v3.presentation.design} cafe-palette--${v3.presentation.palette}`} data-color-palette={isCafeOriginalColorPalette(v3) ? "original" : "custom"} data-mode={v3.presentation.mode} data-font={v3.presentation.font} style={brandColorStyle(v3)}><header className="cafe-hero cafe-page-header"><a className="cafe-wordmark" href={basePath}>{v3.businessName}</a><nav className="cafe-nav" aria-label="Main navigation">{navigation.map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}</nav></header><main className="product-page custom-page"><nav className="product-breadcrumbs" aria-label="Breadcrumb"><a href={basePath}>Home</a><span> / </span><span>{page.title}</span></nav><h1>{page.title}</h1>{page.sections.filter((section) => section.visible).map((section) => <section id={section.id} className="custom-page-section" key={section.id}><h2>{section.title}</h2><p>{section.body}</p></section>)}</main><CafePublicFooter content={v3} basePath={basePath} /></div>;
    }
  }
  if (content.templateVersion !== "3") {
    const location = new URL(routePath, "https://habesha.invalid");
    const basePath = `/site/${content.slug}`;
    const relativePath = location.pathname.startsWith(basePath) ? location.pathname.slice(basePath.length) || "/" : location.pathname;
    if (location.pathname === `${basePath}/products` || location.pathname === `${basePath}/products/`) {
      const version2 = content.templateVersion === "2" ? content : upgradeCafeWebsiteContent(content);
      const catalogContent = upgradeCafeWebsiteContentV2(version2);
      return <div className={`cafe-site cafe-site--${version2.presentation.theme} cafe-site--v2 cafe-design--${version2.presentation.design} cafe-palette--${version2.presentation.palette}`} data-mode={version2.presentation.mode} data-font={version2.presentation.font} style={brandColorStyle(version2)}><ProductPublicPage content={catalogContent} path="/products" basePath={basePath} /><CafePublicFooter content={catalogContent} basePath={basePath} /></div>;
    }
  }

  // Signature (modern-editorial) has its own home page. Generated designs, v1 content and every
  // other route keep their existing renderers.
  if (isSignatureDesign(content, generatedDesignConfig) && isSignatureHomeRoute(routePath, basePath)) {
    const signatureContent = content.templateVersion === "3" ? content : upgradeCafeWebsiteContentV2(content);
    return <SignatureCafeHome content={signatureContent} navigation={cafeV3Navigation(signatureContent, basePath)} mediaBasePath={mediaBasePath} routePath={routePath} previewWindow={previewWindow} brandStyle={brandColorStyle(content)} />;
  }

  const requestedPath = new URL(routePath, "https://habesha.invalid").pathname;
  const isMenuRoute = requestedPath === `${basePath}/menu` || requestedPath.startsWith(`${basePath}/menu/`);
  if (isMenuRoute || isReferenceRoute(routePath, content)) return <ReferenceCafeRendererAdapter content={content} mediaBasePath={mediaBasePath} routePath={routePath} onNavigate={onNavigate} viewportWidth={viewportWidth} previewWindow={previewWindow} publicReviews={publicReviews} previewReviews={previewReviews} generatedDesignConfig={generatedDesignConfig} />;

  return <div className={`cafe-site cafe-site--${content.presentation.theme}${isV2 ? ` cafe-site--v2 cafe-design--${content.presentation.design} cafe-palette--${content.presentation.palette}` : ""}`} data-color-palette={v3 ? (isCafeOriginalColorPalette(v3) ? "original" : "custom") : isV2 && content.presentation.brandColors ? "custom" : "original"} data-mode={isV2 ? content.presentation.mode : undefined} data-font={isV2 ? content.presentation.font : undefined} style={brandColorStyle(content)} id="home">
    {rendered.hero && <header className="cafe-hero" style={sectionOrder("home")}>
      <div className="cafe-nav-wrap">
        <a className="cafe-wordmark" href="#home" aria-label={`${content.businessName}, home`}><span aria-hidden="true">✳</span>{content.businessName}</a>
        <nav className="cafe-nav" aria-label="Main navigation">{navigation.map((item) => <a href={item.href} key={item.href}>{item.label}</a>)}</nav>
        {rendered.contact && contact?.phone && <a className="cafe-nav-cta" href={`tel:${phoneHref}`}>Call</a>}
      </div>
      <div className={`cafe-hero-inner${hasHeroActions ? "" : " cafe-hero-inner--no-actions"}`}>
        <div className="cafe-hero-copy">{content.hero.supportingNote?.trim() && <p className="cafe-note">{content.hero.supportingNote}</p>}<h1>{content.hero.title}</h1><p className="cafe-lede">{content.hero.description}</p>
          {hasHeroActions && <div className="cafe-actions">{content.hero.primaryActionLabel?.trim() && <a className="cafe-button cafe-button--dark" href={`${basePath}/menu`}>{content.hero.primaryActionLabel}</a>}{content.hero.secondaryActionLabel?.trim() && <a className="cafe-button cafe-button--light" href={`${basePath}#contacts`}>{content.hero.secondaryActionLabel}</a>}</div>}
        </div>
        <div className="cafe-hero-art">
          {content.hero.imageUrl && !heroImageFailed ? <img className="cafe-hero-image" src={imageSource(content.hero.imageUrl)} alt={content.hero.imageAlt ?? ""} fetchPriority="high" style={{ objectPosition: content.hero.imagePosition ?? "center" }} onError={() => setHeroImageFailed(true)} /> : <div className="cafe-hero-image cafe-photo-placeholder" role="img" aria-label="Decorative coffee motif"><span>☕</span></div>}
          <div className="cafe-stamp" aria-hidden="true"><span>{content.businessName}</span><b>✳</b></div>
          {content.hero.secondaryImageUrl && <img className="cafe-secondary-image" src={imageSource(content.hero.secondaryImageUrl)} alt={content.hero.secondaryImageAlt ?? ""} loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} />}
        </div>
      </div>
      {rendered.menu && <a className="cafe-scroll-cue" href={`${basePath}/menu`}>Menu <span aria-hidden="true">↓</span></a>}
    </header>}

    {rendered.featured && <div id="featured-menu"><FeaturedMenuItems menu={content.menu} settings={content.featuredMenu} basePath={`/site/${content.slug}`} mediaBasePath={mediaBasePath} /></div>}


    {rendered.about && about && <section className="cafe-about" id="about" style={sectionOrder("about")} aria-labelledby="about-title">{about.imageUrl && <div className="cafe-about-image"><img src={imageSource(about.imageUrl)} alt={about.imageAlt ?? ""} loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} /></div>}<div className="cafe-about-copy"><p className="cafe-eyebrow">About</p><h2 id="about-title">{about.title}</h2>{about.story.trim() && <p>{about.story}</p>}{about.supportingDescription?.trim() && <p className="cafe-about-supporting">{about.supportingDescription}</p>}{about.details?.some((detail) => detail.trim()) && <ul>{about.details.filter((detail) => detail.trim()).map((detail) => <li key={detail}>{detail}</li>)}</ul>}</div></section>}

    {rendered.gallery && content.gallery && <section className="cafe-section cafe-gallery" id="gallery" style={sectionOrder("gallery")} aria-labelledby="gallery-title"><div className="cafe-section-heading"><p className="cafe-eyebrow">Gallery</p><h2 id="gallery-title">{content.gallery.title}</h2>{content.gallery.intro?.trim() && <p>{content.gallery.intro}</p>}</div><Carousel className="mx-auto max-w-6xl"><CarouselContent className="-ml-0">{galleryImages.map((image) => <CarouselItem key={image.id} className="pl-0"><a className="group relative block overflow-hidden rounded-xl" href={imageSource(image.imageUrl)} rel="noopener noreferrer" target="_blank" aria-label={`${image.alt}${image.caption ? ` — ${image.caption}` : ""} (opens image in a new tab)`}><img className="aspect-[4/3] w-full object-cover transition duration-300 group-hover:scale-[1.02]" src={imageSource(image.imageUrl)} alt={image.alt} loading="lazy" onError={() => setFailedGalleryImages((failed) => new Set(failed).add(image.id))} />{image.caption && <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-4 pb-3 pt-8 text-sm text-white">{image.caption}</span>}</a></CarouselItem>)}</CarouselContent><CarouselPrevious /><CarouselNext /></Carousel></section>}

    {rendered.contact && contact && <section className={`cafe-contact${hasMap ? " cafe-contact--with-map" : ""}`} id="contacts" style={sectionOrder("contact")} aria-labelledby="contact-title"><div className="cafe-contact-information"><div className="cafe-contact-intro"><p className="cafe-eyebrow">Contact</p><h2 id="contact-title">{v3?.presentation.sections.find((section) => section.type === "contact")?.title ?? content.businessName}</h2>{formattedAddress && <p>{formattedAddress}</p>}{contact.mapUrl && <a className="cafe-map-link" href={contact.mapUrl} rel="noopener noreferrer" target="_blank">Get directions <span aria-hidden="true">↗</span></a>}</div><div className="cafe-contact-details"><h3>Contact details</h3>{contact.phone && <p><span>Phone</span><a href={`tel:${phoneHref}`}>{contact.phone}</a></p>}{contact.email && <p><span>Email</span><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}{contact.openingHours?.length ? <div className="cafe-hours"><h4>Opening hours</h4>{weekdayOrder.map((day) => { const row = contact.openingHours?.find((item) => item.day === day); return row ? <p key={day}><span>{day}</span><span>{row.closed ? "Closed" : `${row.opensAt} – ${row.closesAt}`}</span></p> : null; })}</div> : null}<div className="cafe-socials">{contact.socialLinks?.map((social) => <a href={social.url} key={`${social.label}-${social.url}`} rel="noopener noreferrer" target="_blank">{social.label} ↗</a>)}</div></div></div>{hasMap && contact.mapCoordinates && <div className="cafe-contact-map"><PublicLocationMap location={contact.mapCoordinates} label={`Map showing ${contact.mapAddress?.trim() || formattedAddress || content.businessName}`} previewWindow={previewWindow} /></div>}</section>}

    {isV2 && content.faq?.questions.length && content.presentation.sections.some((section) => section.id === "faq" && section.visible) ? <section className="cafe-section cafe-faq" id="faq" style={sectionOrder("faq")} aria-labelledby="faq-title"><div className="cafe-section-heading"><p className="cafe-eyebrow">FAQ</p><h2 id="faq-title">{content.faq.title}</h2></div><div className="cafe-faq-list">{content.faq.questions.map((entry) => <details key={entry.id}><summary>{entry.question}</summary><p>{entry.answer}</p></details>)}</div></section> : null}
    {isV2 && content.customSections?.map((section) => content.presentation.sections.some((item) => item.id === section.id && item.visible) && section.body.trim() ? <section className="cafe-section cafe-custom" id={section.id} style={sectionOrder(section.id)} key={section.id} aria-labelledby={`${section.id}-title`}><div className="cafe-section-heading"><p className="cafe-eyebrow">{section.navLabel}</p><h2 id={`${section.id}-title`}>{section.title}</h2></div>{section.imageUrl && <img className="cafe-custom-image" src={imageSource(section.imageUrl)} alt={section.imageAlt ?? ""} loading="lazy" />}<p className="cafe-custom-body">{section.body}</p></section> : null)}

    {!rendered.contact && <span id="contacts" className="cafe-contact-anchor" aria-hidden="true" />}
    <CafePublicFooter content={content} basePath={basePath} />
  </div>;
}

export function CafeWebsiteTemplate(props: { content: CafeWebsiteAnyContent; mediaBasePath?: string; routePath?: string; onNavigate?: (path: string) => void; viewportWidth?: number; previewWindow?: Window; publicReviews?: ReactNode; previewReviews?: ReactNode; initialRatingSummaries?: PublicRatingSummaries; fetchRatings?: boolean; platformBrandingEnabled?: boolean; generatedDesignConfig?: GeneratedTemplateDesignConfig }) {
  const config = props.generatedDesignConfig;
  const vars = config ? ({ "--cafe-gen-primary": config.palette.primary, "--cafe-gen-secondary": config.palette.secondary, "--cafe-gen-background": config.palette.background, "--cafe-gen-surface": config.palette.surface, "--cafe-gen-text": config.palette.text, "--cafe-gen-muted": config.palette.mutedText, "--cafe-gen-accent": config.palette.accent, "--cafe-gen-border": config.palette.border, "--cafe-gen-section-gap": config.globalStyle.sectionSpacing === "compact" ? "3rem" : config.globalStyle.sectionSpacing === "spacious" ? "9rem" : "6rem", "--cafe-gen-content-width": config.globalStyle.contentWidth === "narrow" ? "900px" : config.globalStyle.contentWidth === "wide" ? "1440px" : "1200px", "--cafe-gen-density": config.globalStyle.density === "compact" ? ".75" : config.globalStyle.density === "spacious" ? "1.25" : "1", "--cafe-gen-mobile-columns": config.responsive.mobileMenuColumns, "--cafe-gen-menu-columns": config.menu.columns, "--cafe-gen-heading-weight": config.typography.headingWeight === "regular" ? 400 : config.typography.headingWeight === "medium" ? 500 : 700, "--cafe-gen-type-scale": config.typography.scale === "compact" ? ".9" : config.typography.scale === "expressive" ? "1.12" : "1" } as CSSProperties) : undefined;
  return <PublicPlatformBrandingProvider enabled={props.platformBrandingEnabled}><PublicRatingSummariesProvider slug={props.content.slug} initialSummaries={props.initialRatingSummaries} fetchRatings={props.fetchRatings}><div className={config ? "cafe-site cafe-generated-config" : undefined} data-generated={config ? "true" : undefined} data-mode={config?.globalStyle.mode} data-tone={config?.globalStyle.tone} data-density={config?.globalStyle.density} data-header-surface={config?.header.surface} data-navigation-style={config?.header.navigationStyle} data-hero-layout={config?.hero.layout} data-hero-position={config?.hero.imagePosition} data-hero-alignment={config?.hero.textAlignment} data-hero-overlay={config?.hero.overlay} data-menu-presentation={config?.menu.presentation} data-menu-columns={config?.menu.columns} data-menu-price={config?.menu.priceAlignment} data-menu-image-placement={config?.menu.imagePlacement} data-menu-category-navigation={config?.menu.categoryNavigation} data-about-layout={config?.about.layout} data-about-image-position={config?.about.imagePosition} data-about-alignment={config?.about.textAlignment} data-gallery-presentation={config?.gallery.presentation} data-gallery-columns={config?.gallery.columns} data-gallery-shape={config?.gallery.imageShape} data-contact-layout={config?.contact.layout} data-contact-alignment={config?.contact.alignment} data-map-action={config?.contact.mapAction} data-footer-presentation={config?.footer.presentation} data-footer-divider={config?.footer.divider} data-card-style={config?.cards.style} data-card-radius={config?.cards.radius} data-responsive-breakpoint={config?.responsive.breakpoint} data-mobile-navigation={config?.responsive.mobileNavigation} data-mobile-hero-order={config?.responsive.mobileHeroOrder} data-global-density={config?.globalStyle.density} data-generated-typography={config?.typography.preset} data-global-spacing={config?.globalStyle.sectionSpacing} data-content-width={config?.globalStyle.contentWidth} style={vars}><CafeWebsiteTemplateContent {...props} /></div></PublicRatingSummariesProvider></PublicPlatformBrandingProvider>;
}
