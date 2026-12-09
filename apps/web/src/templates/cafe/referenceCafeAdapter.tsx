import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { CafeWebsiteAnyContent } from "@habesha/contracts";
import { createMenuItemRouteKey, parseMenuItemRouteKey } from "@habesha/contracts";
import { CafeWebsiteContentV2Schema, CafeWebsiteContentV3Schema, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import type { CafeWebsiteData, MediaAsset, PreviewRoute } from "./referenceModel";
import { CafeWebsiteRenderer } from "./ReferenceCafeWebsiteRenderer";
import type { GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { builtInCafeOriginalColors, isCafeOriginalColorPalette } from "./builtInCafeContent";

const paletteColors: Record<string, [string, string, string, string]> = {
  "forest-cream": ["#1E3A2F", "#9A6B3B", "#FAF9F6", "#1C1B18"],
  "coffee-terracotta": ["#4A2C1D", "#B8834A", "#FFFFFF", "#181412"],
  "charcoal-gold": ["#1F2937", "#8B6F47", "#F7F7F5", "#111827"],
  "olive-sand": ["#53583B", "#A06D44", "#F1EDDF", "#24251F"],
  "burgundy-ivory": ["#683C43", "#A85B50", "#F5EFEA", "#241A1B"],
  "ocean-stone": ["#34545B", "#B36D51", "#EDF0ED", "#1A2223"],
  "terracotta-linen": ["#A65338", "#6F6340", "#F5EBDD", "#342B26"],
};

function mixHex(color: string, target: string, amount: number): string {
  const channels = (hex: string) => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  const source = channels(color);
  const destination = channels(target);
  return `#${source.map((channel, index) => Math.round(channel * (1 - amount) + destination[index]! * amount).toString(16).padStart(2, "0")).join("")}`;
}

function isPreviewHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try { const parsed = new URL(value); return parsed.protocol === "http:" || parsed.protocol === "https:"; }
  catch { return false; }
}

function sanitizePreviewSocialLinks(content: CafeWebsiteAnyContent): CafeWebsiteAnyContent {
  const draft = structuredClone(content) as CafeWebsiteAnyContent & { contact?: { socialLinks?: Array<{ label: string; url: string }> } };
  if (draft.contact?.socialLinks) draft.contact.socialLinks = draft.contact.socialLinks.filter((link) => isPreviewHttpUrl(link.url));
  return draft;
}

function upgraded(content: CafeWebsiteAnyContent) {
  const previewContent = sanitizePreviewSocialLinks(content);
  if (previewContent.templateVersion === "3") return CafeWebsiteContentV3Schema.parse(previewContent);
  const version2 = previewContent.templateVersion === "2" ? CafeWebsiteContentV2Schema.parse(previewContent) : upgradeCafeWebsiteContent(previewContent);
  return upgradeCafeWebsiteContentV2(version2);
}

function makeReferenceData(content: CafeWebsiteAnyContent, mediaBasePath?: string): { siteData: CafeWebsiteData; mediaAssets: MediaAsset[] } {
  const current = upgraded(content);
  const mediaAssets: MediaAsset[] = [];
  const assetByUrl = new Map<string, MediaAsset>();
  const addAsset = (url?: string, alt?: string, title?: string): string | null => {
    if (!url) return null;
    const existing = assetByUrl.get(url);
    if (existing) return existing.id;
    const id = `asset-${mediaAssets.length}`;
    const resolvedUrl = url.startsWith("/media/") && mediaBasePath ? `${mediaBasePath}${url.slice("/media".length)}` : url;
    const asset: MediaAsset = { id, url: resolvedUrl, title: title ?? "Website image", alt: alt ?? title ?? "Website image", category: "Upload" };
    mediaAssets.push(asset); assetByUrl.set(url, asset);
    return id;
  };
  const menuItems = current.menu?.categories.flatMap((category) => category.items.map((item) => ({
    id: `${category.id}:${item.id}`, categoryId: category.id, name: item.name, slug: createMenuItemRouteKey(category.id, item.id),
    description: item.description ?? "", price: item.price.amount, currency: item.price.currency,
    imageId: addAsset(item.imageUrl, item.imageAlt, item.name), featured: item.featured,
  }))) ?? [];
  const hours = current.contact?.openingHours ?? [];
  const rangeFor = (days: readonly string[]) => [...new Set(days.flatMap((day) => {
    const row = hours.find((entry) => entry.day === day);
    return row ? [`${row.closed ? "Closed" : `${row.opensAt}–${row.closesAt}`}`] : [];
  }))].join(" · ");
  const socials = current.contact?.socialLinks ?? [];
  const socialEntry = (name: "Instagram" | "Facebook" | "WhatsApp") => socials.find((entry) => entry.label.toLowerCase() === name.toLowerCase());
  const social = (name: "Instagram" | "Facebook" | "WhatsApp") => socialEntry(name)?.url ?? "";
  const socialHandles = current.contact?.socialHandles;
  const originalPalette = builtInCafeOriginalColors[current.presentation.design];
  const palette = originalPalette
    ? [originalPalette.primary!, originalPalette.secondary!, originalPalette.background!, originalPalette.text!] as [string, string, string, string]
    : paletteColors[current.presentation.palette] ?? paletteColors[current.presentation.theme] ?? paletteColors["forest-cream"]!;
  const colors = current.presentation.brandColors;
  const font = current.presentation.font;
  const typographyId = font === "modern-sans" ? "modern-geometric" : font === "elegant-serif" ? "classic-bistro" : font === "refined-hospitality" ? "refined-heritage" : "editorial-serif";
  const detailParts = current.about?.details ?? [];
  const address = current.contact?.address;
  const contactAddress = address ? [address.street, address.locality, address.region, address.country].filter(Boolean).join(", ") : "";
  const visible = (type: string) => type === "home" ? true : current.presentation.sections.find((entry) => entry.type === type)?.visible ?? current.presentation.visibleSections[type as keyof typeof current.presentation.visibleSections] ?? true;
  const featured = current.featuredMenu;
  const aboutContentExists = Boolean(current.about && (current.about.story.trim() || current.about.imageUrl || current.about.details?.some((detail) => detail.trim())));
  const mapAddress = current.contact?.mapEnabled && current.contact.mapCoordinates ? current.contact.mapAddress?.trim() || contactAddress || `${current.contact.mapCoordinates.latitude}, ${current.contact.mapCoordinates.longitude}` : "";
  const contactContentExists = Boolean(current.contact && (current.contact.phone || current.contact.email || contactAddress || current.contact.mapUrl || mapAddress || hours.length || socials.length));
  const siteData: CafeWebsiteData = {
    sections: { hero: true, featured: Boolean(featured?.enabled), about: visible("about") && aboutContentExists, gallery: visible("gallery") && Boolean(current.gallery?.images.length), contact: visible("contact") && contactContentExists },
    navigation: { hero: true, featured: Boolean(featured?.enabled), about: visible("about"), gallery: visible("gallery"), contact: visible("contact") },
    hero: { businessName: current.businessName, headline: current.hero.title, description: current.hero.description, imageId: addAsset(current.hero.imageUrl, current.hero.imageAlt, "Hero photo"), imagePosition: current.hero.imagePosition, primaryButtonText: current.hero.primaryActionLabel?.trim() ?? "Explore the Menu", secondaryButton: { enabled: Boolean(current.hero.secondaryActionLabel?.trim()), text: current.hero.secondaryActionLabel ?? "" }, supportingInfo: { enabled: Boolean(current.hero.supportingNote?.trim()), text: current.hero.supportingNote ?? "" } },
    featuredMenu: { enabled: Boolean(featured?.enabled), heading: featured?.title ?? "Featured menu items", description: featured?.intro ?? "" },
    about: { heading: current.about?.title ?? "Our story", story: current.about?.story ?? "", supportingDescription: current.about?.supportingDescription ?? "", imageId: addAsset(current.about?.imageUrl, current.about?.imageAlt, "About photo"), additionalInfo: { enabled: detailParts.length > 0, foundedYear: detailParts[0] ?? "", originNote: detailParts.slice(1).join(" · ") } },
    gallery: { heading: current.gallery?.title ?? "Gallery", description: current.gallery?.intro ?? "", items: current.gallery?.images.map((image) => ({ id: image.id, imageId: addAsset(image.imageUrl, image.alt, image.caption ?? "Gallery photo") ?? "", caption: image.caption ?? "", alt: image.alt })) ?? [] },
    contact: { heading: current.presentation.sections.find((entry) => entry.type === "contact")?.title ?? "Contact", address: contactAddress, phone: current.contact?.phone ?? "", email: current.contact?.email ?? "", mapAddress, ...(current.contact?.mapEnabled && current.contact.mapCoordinates ? { mapCoordinates: current.contact.mapCoordinates } : {}), openingHours: { enabled: hours.length > 0, weekdays: rangeFor(["monday", "tuesday", "wednesday", "thursday", "friday"]), saturday: rangeFor(["saturday"]), sunday: rangeFor(["sunday"]) }, socialLinks: { enabled: socials.length > 0 || Boolean(socialHandles), instagram: social("Instagram") || socialHandles?.instagram || "", facebook: social("Facebook") || socialHandles?.facebook || "", whatsapp: social("WhatsApp") || socialHandles?.whatsapp || "", instagramUrl: socialEntry("Instagram")?.url, facebookUrl: socialEntry("Facebook")?.url, whatsappUrl: socialEntry("WhatsApp")?.url } },
    menuCategories: current.menu?.categories.map(({ id, name, description, type }) => ({ id, name, description: description ?? "", type })) ?? [],
    menuItems,
    design: { primaryColor: current.presentation.mode === "dark" ? mixHex(colors?.primary ?? palette[0], "#111713", 0.72) : colors?.primary ?? palette[0], secondaryColor: current.presentation.mode === "dark" ? mixHex(colors?.secondary ?? palette[1], "#FFFFFF", 0.78) : colors?.secondary ?? palette[1], backgroundColor: current.presentation.mode === "dark" ? mixHex(colors?.background ?? palette[2], "#101713", 0.88) : colors?.background ?? palette[2], textColor: current.presentation.mode === "dark" ? mixHex(colors?.text ?? palette[3], "#FFFFFF", 0.82) : colors?.text ?? palette[3], typographyId, cornerStyle: current.presentation.design === "minimal-cafe" || current.presentation.design === "contemporary-bistro" ? "sharp" : current.presentation.design === "premium-coffee" ? "soft" : "rounded", heroLayout: current.presentation.design === "premium-coffee" ? "backdrop" : "split", headerStyle: current.presentation.design === "ethiopian-heritage" || current.presentation.design === "contemporary-bistro" ? "centered" : "left" },
    settings: { slug: current.slug },
  };
  return { siteData, mediaAssets };
}

function routeFor(path: string, content: CafeWebsiteAnyContent): PreviewRoute {
  const url = new URL(path, "https://habesha.invalid");
  const base = `/site/${content.slug}`;
  const relativePath = url.pathname.startsWith(base) ? url.pathname.slice(base.length) || "/" : url.pathname;
  const menuPath = relativePath === "/menu" || url.pathname.endsWith("/menu") ? "/menu" : relativePath.startsWith("/menu/") ? relativePath : null;
  if (menuPath === "/menu") {
    const categoryId = url.searchParams.get("category") ?? undefined;
    return { page: "menu", ...(categoryId && content.menu?.categories.some((category) => category.id === categoryId) ? { categoryId } : {}) };
  }
  if (menuPath?.startsWith("/menu/")) {
    const key = menuPath.slice("/menu/".length);
    const parsed = parseMenuItemRouteKey(key);
    if (parsed) return { page: "menu-item", itemSlug: key };
  }
  const anchor = url.hash.slice(1);
  return { page: "home", ...(anchor === "about" || anchor === "gallery" || anchor === "contacts" || anchor === "contact" ? { anchor: anchor === "contacts" ? "contact" : anchor } : {}) };
}

function routePath(route: PreviewRoute, slug: string): string {
  const base = `/site/${slug}`;
  if (route.page === "menu") return `${base}/menu${route.categoryId ? `?category=${encodeURIComponent(route.categoryId)}` : ""}`;
  if (route.page === "menu-item") return `${base}/menu/${route.itemSlug}`;
  return `${base}${route.anchor ? `#${route.anchor === "contact" ? "contacts" : route.anchor}` : ""}`;
}

export function ReferenceCafeRendererAdapter({ content, mediaBasePath, routePath: currentPath = "/", onNavigate, viewportWidth, previewWindow, publicReviews, previewReviews, generatedDesignConfig }: { content: CafeWebsiteAnyContent; mediaBasePath?: string; routePath?: string; onNavigate?: (path: string) => void; viewportWidth?: number; previewWindow?: Window; publicReviews?: React.ReactNode; previewReviews?: React.ReactNode; generatedDesignConfig?: GeneratedTemplateDesignConfig }) {
  const normalized = useMemo(() => upgraded(content), [content]);
  const { siteData, mediaAssets } = useMemo(() => makeReferenceData(content, mediaBasePath), [content, mediaBasePath]);
  const [route, setRoute] = useState<PreviewRoute>(() => routeFor(currentPath, content));
  const [width, setWidth] = useState(viewportWidth ?? 1024);
  useLayoutEffect(() => setRoute(routeFor(currentPath, content)), [currentPath, content]);
  useEffect(() => {
    if (viewportWidth !== undefined) { setWidth(viewportWidth); return; }
    const resizeWindow = previewWindow ?? window;
    const resize = () => setWidth(resizeWindow.innerWidth);
    resize(); resizeWindow.addEventListener("resize", resize);
    return () => resizeWindow.removeEventListener("resize", resize);
  }, [previewWindow, viewportWidth]);
  const navigateRoute = (next: PreviewRoute) => {
    setRoute(next);
    onNavigate?.(routePath(next, content.slug));
  };
  const brandColors = normalized.presentation.brandColors;
  const generated = generatedDesignConfig;
  const generatedPalette = generated ? { ...generated.palette, ...(brandColors ? { primary: brandColors.primary, secondary: brandColors.secondary, background: brandColors.background, text: brandColors.text } : {}) } : undefined;
  const generatedTypography: Record<GeneratedTemplateDesignConfig["typography"]["preset"], string> = { "editorial-serif": "editorial-serif", "classic-bistro": "classic-bistro", "modern-geometric": "modern-geometric", "refined-heritage": "refined-heritage" };
  const generatedStyle = generated ? ({
    "--cafe-gen-primary": generatedPalette!.primary, "--cafe-gen-secondary": generatedPalette!.secondary,
    "--cafe-gen-background": generatedPalette!.background, "--cafe-gen-surface": generatedPalette!.surface,
    "--cafe-gen-text": generatedPalette!.text, "--cafe-gen-muted": generatedPalette!.mutedText,
    "--cafe-gen-accent": generatedPalette!.accent, "--cafe-gen-border": generatedPalette!.border,
    "--cafe-gen-section-gap": generated.globalStyle.sectionSpacing === "compact" ? "3rem" : generated.globalStyle.sectionSpacing === "spacious" ? "9rem" : "6rem",
    "--cafe-gen-content-width": generated.globalStyle.contentWidth === "narrow" ? "900px" : generated.globalStyle.contentWidth === "wide" ? "1440px" : "1200px",
    "--cafe-gen-density": generated.globalStyle.density === "compact" ? ".75" : generated.globalStyle.density === "spacious" ? "1.25" : "1",
    "--cafe-gen-mobile-columns": generated.responsive.mobileMenuColumns,
    "--cafe-gen-menu-columns": generated.menu.columns,
    "--cafe-gen-heading-weight": generated.typography.headingWeight === "regular" ? 400 : generated.typography.headingWeight === "medium" ? 500 : 700,
    "--cafe-gen-type-scale": generated.typography.scale === "compact" ? ".9" : generated.typography.scale === "expressive" ? "1.12" : "1",
    "--cafe-gen-breakpoint": generated.responsive.breakpoint === "compact" ? "600px" : generated.responsive.breakpoint === "wide" ? "900px" : "720px",
  } as React.CSSProperties) : undefined;
  const brandStyle = brandColors ? { "--cafe-brand-primary": brandColors.primary, "--cafe-brand-secondary": brandColors.secondary, "--cafe-brand-background": brandColors.background, "--cafe-brand-text": brandColors.text, "--cafe-brand-deep": `color-mix(in srgb, ${brandColors.primary} 70%, #101d17)`, "--cafe-brand-paper": `color-mix(in srgb, ${brandColors.background} 56%, white)`, "--cafe-brand-muted": `color-mix(in srgb, ${brandColors.text} 68%, ${brandColors.background})`, "--cafe-brand-dark-primary": `color-mix(in srgb, ${brandColors.primary} 72%, #111713)`, "--cafe-brand-dark-secondary": `color-mix(in srgb, ${brandColors.secondary} 78%, white)`, "--cafe-brand-dark-background": mixHex(brandColors.background, "#101713", 0.88), "--cafe-brand-dark-paper": `color-mix(in srgb, ${mixHex(brandColors.background, "#101713", 0.88)} 55%, #252a27)`, "--cafe-brand-dark-text": mixHex(brandColors.text, "#FFFFFF", 0.82) } as React.CSSProperties : undefined;
  if (generated) {
    siteData.design = { ...siteData.design, primaryColor: generatedPalette!.primary, secondaryColor: generatedPalette!.secondary, backgroundColor: generatedPalette!.background, textColor: generatedPalette!.text, typographyId: generatedTypography[generated.typography.preset], cornerStyle: generated.cards.radius === "sharp" ? "sharp" : generated.cards.radius === "soft" || generated.cards.radius === "rounded" ? "soft" : "rounded", heroLayout: generated.hero.layout === "backdrop" ? "backdrop" : "split", headerStyle: generated.header.alignment };
  }
  const reviewStyle = {
    "--review-primary": siteData.design.primaryColor,
    "--review-accent": siteData.design.secondaryColor,
    "--review-background": siteData.design.backgroundColor,
    "--review-surface": generatedPalette?.surface ?? `color-mix(in srgb, ${siteData.design.backgroundColor} 86%, ${siteData.design.textColor})`,
    "--review-text": siteData.design.textColor,
    "--review-muted": generatedPalette?.mutedText ?? `color-mix(in srgb, ${siteData.design.textColor} 68%, ${siteData.design.backgroundColor})`,
    "--review-border": generatedPalette?.border ?? `color-mix(in srgb, ${siteData.design.textColor} 22%, transparent)`,
    "--review-radius": generated ? (generated.cards.radius === "sharp" ? "2px" : generated.cards.radius === "soft" ? "20px" : "12px") : siteData.design.cornerStyle === "sharp" ? "0px" : siteData.design.cornerStyle === "soft" ? "20px" : "10px",
  } as React.CSSProperties;
  return <div className={`cafe-site cafe-site--v2 cafe-design--${generated ? "generated" : normalized.presentation.design} cafe-palette--${generated ? "generated" : normalized.presentation.palette}`} data-color-palette={generated ? "custom" : isCafeOriginalColorPalette(normalized) ? "original" : "custom"} data-disable-animations={normalized.settings?.disableAnimations ? "true" : undefined} data-mode={generated?.globalStyle.mode ?? normalized.presentation.mode} data-font={generated?.typography.preset ?? normalized.presentation.font} data-generated={generated ? "true" : undefined} data-tone={generated?.globalStyle.tone} data-density={generated?.globalStyle.density} data-header-surface={generated?.header.surface} data-navigation-style={generated?.header.navigationStyle} data-hero-layout={generated?.hero.layout} data-hero-position={generated?.hero.imagePosition} data-hero-alignment={generated?.hero.textAlignment} data-hero-overlay={generated?.hero.overlay} data-menu-presentation={generated?.menu.presentation} data-menu-columns={generated?.menu.columns} data-menu-price={generated?.menu.priceAlignment} data-menu-image-placement={generated?.menu.imagePlacement} data-menu-category-navigation={generated?.menu.categoryNavigation} data-about-layout={generated?.about.layout} data-about-image-position={generated?.about.imagePosition} data-about-alignment={generated?.about.textAlignment} data-gallery-presentation={generated?.gallery.presentation} data-gallery-columns={generated?.gallery.columns} data-gallery-shape={generated?.gallery.imageShape} data-contact-layout={generated?.contact.layout} data-contact-alignment={generated?.contact.alignment} data-map-action={generated?.contact.mapAction} data-footer-presentation={generated?.footer.presentation} data-footer-divider={generated?.footer.divider} data-card-style={generated?.cards.style} data-card-radius={generated?.cards.radius} data-responsive-breakpoint={generated?.responsive.breakpoint} data-mobile-navigation={generated?.responsive.mobileNavigation} data-mobile-hero-order={generated?.responsive.mobileHeroOrder} style={{ ...brandStyle, ...generatedStyle, ...reviewStyle }}><CafeWebsiteRenderer siteData={siteData} mediaAssets={mediaAssets} route={route} onRouteChange={navigateRoute} isCompactViewport={width <= (generated?.responsive.breakpoint === "compact" ? 560 : generated?.responsive.breakpoint === "wide" ? 760 : 640)} isTabletViewport={width > 640 && width <= 900} previewWindow={previewWindow} design={generated ? "generated" : normalized.presentation.design} generatedMobileNavigation={generated?.responsive.mobileNavigation} generatedMenu={generated?.menu} generatedPalette={generatedPalette} fullPage publicReviews={publicReviews} previewReviews={previewReviews} /></div>;
}

export function isReferenceRoute(path: string, content: CafeWebsiteAnyContent): boolean {
  if (content.templateVersion === "1") return false;
  const route = routeFor(path, content);
  if (route.page === "home" && "sections" in content.presentation) {
    const hasVisibleFaq = content.presentation.sections.some((section) => section.visible && section.type === "faq") && Boolean(content.faq?.questions.length);
    const hasVisibleCustom = content.presentation.sections.some((section) => section.visible && section.type === "custom") && Boolean(content.customSections?.some((section) => section.body.trim()));
    if (hasVisibleFaq || hasVisibleCustom) return false;
  }
  return true;
}
