import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { actionHref } from "./builtInCafeContent";
import { cafeOpenStatusLabel, cafeWeekdays, useCafeOpenStatus } from "./cafeOpenNow";
import { usePublicPlatformBranding } from "./platformBranding";
import { signatureTheme } from "./signatureTheme";
import "./signatureCafe.css";

export type SignatureContent = CafeWebsiteContentV3;
export type SignatureSection = SignatureContent["presentation"]["sections"][number];
export type SignatureNavLink = { href: string; label: string };

/** Image with a designed fallback: never a broken image box. */
export function SignatureImage({ src, alt, className, loading = "lazy", style, fallbackLetter }: { src?: string; alt: string; className?: string; loading?: "lazy" | "eager"; style?: CSSProperties; fallbackLetter: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <span className={`sg-fallback ${className ?? ""}`} role="img" aria-label={alt || "No photo yet"}><b aria-hidden="true">{fallbackLetter}</b></span>;
  return <img className={className} src={src} alt={alt} loading={loading} decoding="async" fetchPriority={loading === "eager" ? "high" : undefined} style={style} onError={() => setFailed(true)} />;
}

/** Resolves stored `/media/…` paths against the site's media base, as the rest of the café templates do. */
export const signatureMediaResolver = (mediaBasePath?: string) => (value: string) => value.startsWith("/media/") && mediaBasePath ? `${mediaBasePath}${value.slice("/media".length)}` : value;

/**
 * What the Signature site renders, shared by its home, menu and item pages so every page has the same
 * header links (Home, the full Menu, Featured, then the home sections that render) and footer.
 */
export function signatureModel(content: SignatureContent, navigation: SignatureNavLink[]) {
  const base = `/site/${content.slug}`;
  const sections = content.presentation.sections;
  const categories = (content.menu?.categories ?? []).filter((category) => category.items.length > 0);
  const featured = content.featuredMenu.enabled ? categories.flatMap((category) => category.items.filter((item) => item.featured).map((item) => ({ item, category }))).slice(0, 3) : [];
  const about = content.about;
  const contact = content.contact;
  const address = contact?.address;
  const addressParts = address ? [address.street, address.locality, address.region, address.country].filter((part): part is string => Boolean(part?.trim())) : [];
  const hours = cafeWeekdays.flatMap((day) => contact?.openingHours?.find((entry) => entry.day === day) ?? []);
  const handles = contact?.socialHandles ? ([["Instagram", contact.socialHandles.instagram], ["Facebook", contact.socialHandles.facebook], ["WhatsApp", contact.socialHandles.whatsapp]] as const).filter(([, value]) => Boolean(value?.trim())) : [];
  const hasMap = Boolean(contact?.mapEnabled && contact.mapCoordinates);
  const directions = contact?.mapUrl ?? (contact?.mapEnabled ? (contact.mapCoordinates ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}` : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined) : undefined);
  const hasContact = Boolean(addressParts.length || contact?.phone || contact?.email || directions || hasMap || hours.length || contact?.socialLinks?.length || handles.length);
  const customFor = (id: string) => content.customSections?.find((entry) => entry.id === id);
  const renders = (section: SignatureSection): boolean => {
    if (!section.visible) return false;
    if (section.type === "menu") return categories.length > 0;
    if (section.type === "about") return Boolean(about && (about.story.trim() || about.imageUrl || about.details?.some((detail) => detail.trim())));
    if (section.type === "gallery") return Boolean(content.gallery?.images.length);
    if (section.type === "contact") return Boolean(contact && hasContact);
    if (section.type === "faq") return Boolean(content.faq?.questions.length);
    if (section.type === "custom") { const custom = customFor(section.id); return Boolean(custom && (custom.body.trim() || custom.imageUrl)); }
    return false;
  };
  const bodySections = sections.filter((section) => section.type !== "home" && renders(section));
  const contactRenders = bodySections.some((section) => section.type === "contact");
  const menuRenders = bodySections.some((section) => section.type === "menu");
  const showFeatured = featured.length > 0;
  const domId = (section: SignatureSection) => section.type === "contact" ? "contacts" : section.id;

  // Navigation: configured links, pointed only at sections that actually render.
  const links: Array<SignatureNavLink & { key: string }> = [{ href: base, label: "Home", key: "home" }, { href: `${base}/menu`, label: "Menu", key: "menu" }];
  if (showFeatured) links.push({ href: `${base}#featured-menu`, label: "Featured", key: "featured" });
  for (const section of bodySections) if (section.type === "about" || section.type === "gallery" || section.type === "contact") links.push({ href: `${base}#${domId(section)}`, label: section.navLabel || section.title, key: section.type });
  for (const link of navigation) {
    const pathname = new URL(link.href, "https://signature.invalid").pathname;
    if (pathname === base || pathname === `${base}/menu` || links.some((entry) => entry.href === link.href)) continue;
    links.push({ ...link, key: `page-${pathname.slice(base.length + 1)}` });
  }

  const primaryHref = actionHref(content.hero.primaryActionHref, menuRenders ? `${base}#menu` : `${base}/menu`);
  const secondaryHref = actionHref(content.hero.secondaryActionHref, contactRenders ? `${base}#contacts` : `${base}/menu`);
  const primaryLabel = content.hero.primaryActionLabel?.trim();
  const secondaryLabel = content.hero.secondaryActionLabel?.trim();
  return { base, sections, categories, featured, about, contact, address, addressParts, hours, handles, hasMap, directions, customFor, bodySections, contactRenders, menuRenders, showFeatured, domId, links, primaryHref, secondaryHref, primaryLabel, secondaryLabel };
}

export type SignatureModel = ReturnType<typeof signatureModel>;

/**
 * The Signature page frame: skip link, sticky masthead with the mobile drawer, `<main>` and footer.
 * `current` marks the active header link; `page` tags non-home pages for styling and tests.
 */
export function SignatureLayout({ content, model, mediaBasePath, previewWindow, brandStyle, current, page, rootRef, children }: {
  content: SignatureContent;
  model: SignatureModel;
  mediaBasePath?: string;
  previewWindow?: Window;
  brandStyle?: CSSProperties;
  current: "home" | "menu";
  page?: "menu" | "menu-item";
  rootRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const root = rootRef ?? ownRef;
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [enhanced, setEnhanced] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const platformBranding = usePublicPlatformBranding();
  const hoursStatus = useCafeOpenStatus(content.contact?.openingHours);
  const { links, contactRenders, address, addressParts, contact, hours, primaryHref, primaryLabel, base } = model;
  const resolve = signatureMediaResolver(mediaBasePath);
  const initial = content.businessName.trim().slice(0, 1).toUpperCase() || "S";
  const theme = signatureTheme(content);

  // --- Behaviour (all client-only; the server markup is complete and readable without it) ---
  useEffect(() => setEnhanced(true), []);
  useEffect(() => {
    const view = previewWindow ?? root.current?.ownerDocument.defaultView ?? undefined;
    if (!view) return;
    const update = () => setScrolled(view.scrollY > 24);
    update();
    view.addEventListener("scroll", update, { passive: true });
    return () => view.removeEventListener("scroll", update);
  }, [previewWindow, root]);
  useEffect(() => {
    // Inner pages keep their sticky bars directly under the masthead, whatever its height.
    const header = headerRef.current;
    const site = root.current;
    if (!page || !header || !site || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => site.style.setProperty("--sg-header-h", `${Math.round(header.getBoundingClientRect().height)}px`));
    observer.observe(header);
    return () => observer.disconnect();
  }, [page, root]);
  useEffect(() => {
    if (!menuOpen) return;
    const documentRef = root.current?.ownerDocument;
    if (!documentRef) return;
    const html = documentRef.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      toggleRef.current?.focus();
    };
    documentRef.addEventListener("keydown", onKeyDown);
    return () => { html.style.overflow = previous; documentRef.removeEventListener("keydown", onKeyDown); };
  }, [menuOpen, root]);

  return <div ref={root} className={`sg-site cafe-design--modern-editorial cafe-palette--${content.presentation.palette}${scrolled ? " sg-site--scrolled" : ""}`} data-template-renderer="signature" data-color-palette={theme.original ? "original" : "custom"} data-mode={content.presentation.mode} data-font={content.presentation.font} data-enhanced={enhanced ? "true" : undefined} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} data-signature-page={page} style={{ ...brandStyle, ...theme.style }}>
    <a className="sg-skip" href="#sg-main" onClick={(event) => { const main = event.currentTarget.ownerDocument.getElementById("sg-main"); if (!main) return; event.preventDefault(); main.focus(); }}>Skip to content</a>
    <header className="sg-header" ref={headerRef}>
      {contactRenders && (address?.locality || contact?.phone || hours.length > 0) && <div className="sg-topline">
        <span>{address?.locality?.trim() || content.businessName}</span>
        {hoursStatus && <span className="sg-topline-status">{cafeOpenStatusLabel(hoursStatus)}</span>}
        {contact?.phone && <a href={`tel:${contact.phone.replace(/[^+\d]/gu, "")}`}>{contact.phone}</a>}
      </div>}
      <div className="sg-mast">
        <a className="sg-wordmark" href={base} aria-label={`${content.businessName}, home`}>
          {content.logo?.imageUrl ? <SignatureImage className="sg-logo" src={resolve(content.logo.imageUrl)} alt={content.logo.imageAlt ?? content.businessName} loading="eager" fallbackLetter={initial} /> : <span className="sg-mono" aria-hidden="true">{initial}</span>}
          <span className="sg-wordmark-name">{content.businessName}</span>
        </a>
        <nav className={`sg-nav${menuOpen ? " is-open" : ""}`} id="sg-navigation" aria-label="Main navigation">
          {links.map((link) => <a key={`${link.key}-${link.href}`} href={link.href} data-nav={link.key} aria-current={link.key === current ? "page" : undefined} onClick={() => setMenuOpen(false)}>{link.label}</a>)}
          {primaryLabel && <a className="sg-nav-cta-mobile" href={primaryHref} onClick={() => setMenuOpen(false)}>{primaryLabel}</a>}
        </nav>
        {primaryLabel && <a className="sg-cta" href={primaryHref}>{primaryLabel}</a>}
        <button ref={toggleRef} className="sg-toggle" type="button" aria-expanded={menuOpen} aria-controls="sg-navigation" onClick={() => setMenuOpen((open) => !open)}><span>{menuOpen ? "Close" : "Menu"}</span><i aria-hidden="true" /></button>
      </div>
    </header>

    <main className="sg-main" id="sg-main" tabIndex={-1}>
      {children}
    </main>

    <footer className="sg-footer">
      <p className="sg-footer-name">{content.businessName}</p>
      <div className="sg-footer-cols">
        <p className="sg-footer-about">{content.description}</p>
        {contactRenders && addressParts.length > 0 && <div><b>Visit</b><span>{addressParts.join(", ")}</span></div>}
        {contactRenders && (contact?.phone || contact?.email) && <div><b>Contact</b>{contact?.phone && <a href={`tel:${contact.phone.replace(/[^+\d]/gu, "")}`}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}</div>}
        <nav aria-label="Site sections"><b>Sections</b>{links.map((link) => <a key={`footer-${link.key}-${link.href}`} href={link.href}>{link.label}</a>)}</nav>
      </div>
      <p className="sg-footer-bottom"><span>{"©"} {new Date().getFullYear()} {content.businessName}</span>{platformBranding && <span className="sg-credit">Powered by Habesha Sites</span>}</p>
    </footer>
  </div>;
}
