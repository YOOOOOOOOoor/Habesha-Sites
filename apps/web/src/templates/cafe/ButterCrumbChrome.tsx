import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { addressText, cafeNavigation, socialLinks } from "./builtInCafeContent";
import { cafeOpenStatusLabel, useCafeOpenStatus } from "./cafeOpenNow";
import { usePublicPlatformBranding } from "./platformBranding";
import { butterCrumbTheme } from "./butterCrumbTheme";

type Content = CafeWebsiteContentV3;
type Section = Content["presentation"]["sections"][number];
export type ButterCrumbLink = { id: string; label: string; href: string };

/** Whether a home section has anything to show, using the same rules as the live Butter & Crumb page. */
export function butterCrumbSectionRenders(content: Content, section: Section): boolean {
  if (!section.visible) return false;
  if (section.type === "home") return true;
  if (section.type === "menu") return Boolean(content.menu?.categories.some((category) => category.items.length > 0));
  if (section.type === "about") return Boolean(content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim())));
  if (section.type === "gallery") return Boolean(content.gallery?.images.length);
  // This template has no Questions (FAQ) section: it is not rendered or listed in the navigation.
  // Stored FAQ entries are kept, so switching to another design still shows them.
  if (section.type === "faq") return false;
  if (section.type === "custom") {
    const custom = content.customSections?.find((item) => item.id === section.id);
    return Boolean(custom && (custom.body.trim() || custom.imageUrl));
  }
  return butterCrumbContactRenders(content);
}

export function butterCrumbContactRenders(content: Content) {
  const contact = content.contact;
  const socials = socialLinks(content);
  return Boolean(contact && (addressText(content) || contact.phone || contact.email || contact.openingHours?.length || socials.links.length || socials.handles.length || (contact.mapEnabled && (contact.mapUrl || contact.mapAddress || contact.mapCoordinates))));
}

/** The site navigation, pointed only at sections and pages that actually render (same rules as the live header). */
export function butterCrumbNavigation(content: Content, base: string): ButterCrumbLink[] {
  if (!content.navigation.length) {
    return content.presentation.sections
      .filter((section) => section.type !== "custom" && butterCrumbSectionRenders(content, section))
      .map((section) => ({ id: section.id, label: section.navLabel || section.title, href: section.type === "home" ? base : `${base}#${section.id}` }));
  }
  return cafeNavigation(content).filter((link) => {
    const href = new URL(link.href, "https://preview.invalid");
    if (!href.hash) return true;
    const sectionId = decodeURIComponent(href.hash.slice(1));
    const page = content.pages.find((item) => `${base}${item.slug ? `/${item.slug}` : ""}` === href.pathname);
    if (!page) return true;
    if (page.id === "home") {
      const section = content.presentation.sections.find((item) => item.id === sectionId);
      return !section || butterCrumbSectionRenders(content, section);
    }
    const pageSection = page.sections.find((item) => item.id === sectionId);
    return Boolean(pageSection?.visible && pageSection.body.trim());
  }).map((link) => ({ id: link.id, label: link.label, href: link.href }));
}

export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/gu, "")}`;

/** Image with a designed fallback tile: never a broken image box. */
export function BcImage({ src, alt, className, loading = "lazy", style, letter }: { src?: string; alt: string; className?: string; loading?: "lazy" | "eager"; style?: CSSProperties; letter: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <span className={`bcw-fallback${className ? ` ${className}` : ""}`} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}><b aria-hidden="true">{letter}</b></span>;
  return <img className={className} src={src} alt={alt} loading={loading} decoding="async" fetchPriority={loading === "eager" ? "high" : undefined} style={style} onError={() => setFailed(true)} />;
}

/**
 * Page frame for every Butter & Crumb route: the striped awning, the sticky header with its
 * mobile sheet, the page itself and the footer. The server markup is complete without JavaScript;
 * the sheet only collapses once the page is enhanced.
 */
export function ButterCrumbShell({ content, context, base, children, primary }: {
  content: Content;
  context: PublicRendererContext;
  base: string;
  children: ReactNode;
  primary?: { label: string; href: string };
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [enhanced, setEnhanced] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const brandingFromContext = usePublicPlatformBranding();
  const branding = context.actions.platformBrandingEnabled ?? brandingFromContext;
  const theme = butterCrumbTheme(content);
  const links = butterCrumbNavigation(content, base);
  const contactShown = content.presentation.sections.some((section) => section.type === "contact" && butterCrumbSectionRenders(content, section));
  const status = useCafeOpenStatus(contactShown ? content.contact?.openingHours : undefined);
  const today = status ? content.contact?.openingHours?.find((entry) => entry.day === status.today) : undefined;
  const initial = content.businessName.trim().slice(0, 1).toUpperCase() || "B";
  const phone = contactShown ? content.contact?.phone : undefined;
  const email = contactShown ? content.contact?.email : undefined;
  const address = contactShown ? addressText(content) : "";
  const socials = contactShown ? socialLinks(content) : { links: [], handles: [] };

  useEffect(() => setEnhanced(true), []);
  useEffect(() => {
    const view = rootRef.current?.ownerDocument.defaultView;
    if (!view) return;
    const update = () => setScrolled(view.scrollY > 12);
    update();
    view.addEventListener("scroll", update, { passive: true });
    return () => view.removeEventListener("scroll", update);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const documentRef = rootRef.current?.ownerDocument;
    if (!documentRef) return;
    const html = documentRef.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = "hidden";
    sheetRef.current?.querySelector<HTMLElement>("a")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      toggleRef.current?.focus();
    };
    documentRef.addEventListener("keydown", onKeyDown);
    return () => { html.style.overflow = previous; documentRef.removeEventListener("keydown", onKeyDown); };
  }, [menuOpen]);

  const statusText = status ? cafeOpenStatusLabel(status) : undefined;
  const dot = status ? <span className={`bcw-dot${status.isOpen ? " is-open" : ""}`} aria-hidden="true" /> : null;

  return <div ref={rootRef} className={`bcw-site cafe-design--butter-crumb${scrolled ? " bcw-site--scrolled" : ""}`} data-template-renderer="butter-crumb" data-color-palette={theme.original ? "original" : "custom"} data-mode={content.presentation.mode} data-font={content.presentation.font} data-enhanced={enhanced ? "true" : undefined} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={theme.style}>
    <a className="bcw-skip" href="#bcw-main" onClick={(event) => { const main = event.currentTarget.ownerDocument.getElementById("bcw-main"); if (!main) return; event.preventDefault(); main.focus(); }}>Skip to content</a>
    <div className="bcw-awning" aria-hidden="true" />
    <header className="bcw-header">
      <div className="bcw-header-in">
        <a className="bcw-brand" href={base} aria-label={`${content.businessName}, home`}>
          {content.logo?.imageUrl ? <BcImage className="bcw-logo" src={context.media.resolve(content.logo.imageUrl)} alt={content.logo.imageAlt ?? content.businessName} loading="eager" letter={initial} /> : <span className="bcw-mono" aria-hidden="true">{initial}</span>}
          <span className="bcw-brand-name">{content.businessName}</span>
        </a>
        <nav className="bcw-nav" aria-label={`${content.businessName} navigation`}>
          {links.map((link) => <a key={link.id} href={link.href}>{link.label}</a>)}
        </nav>
        <div className="bcw-header-end">
          {statusText && <span className="bcw-today">{dot}{today && !today.closed && today.opensAt && today.closesAt ? `Today ${today.opensAt}–${today.closesAt}` : statusText}</span>}
          {primary && <a className="bcw-btn bcw-btn--primary bcw-btn--sm bcw-header-cta" href={primary.href}>{primary.label}</a>}
          <button ref={toggleRef} className="bcw-menu-btn" type="button" aria-expanded={menuOpen} aria-controls="bcw-sheet" onClick={() => setMenuOpen((open) => !open)}><span>{menuOpen ? "Close" : "Menu"}</span><i aria-hidden="true" /></button>
        </div>
      </div>
      <div ref={sheetRef} className={`bcw-sheet${menuOpen ? " is-open" : ""}`} id="bcw-sheet" inert={!menuOpen} data-state={menuOpen ? "open" : "closed"}>
        <nav aria-label={`${content.businessName} menu`}>{links.map((link, index) => <a key={link.id} href={link.href} onClick={() => setMenuOpen(false)}><small>{String(index + 1).padStart(2, "0")}</small>{link.label}</a>)}</nav>
        {(statusText || phone) && <div className="bcw-sheet-foot">{statusText && <p>{dot}{statusText}</p>}{phone && <a className="bcw-btn bcw-btn--primary bcw-btn--lg" href={telHref(phone)} onClick={() => setMenuOpen(false)}>Call {phone}</a>}</div>}
      </div>
    </header>

    <main className="bcw-main" id="bcw-main" tabIndex={-1}>{children}</main>

    {context.actions.publicReviews && <div className="bcw-reviews">{context.actions.publicReviews}</div>}

    <footer className="bcw-footer">
      <div className="bcw-footer-in">
        <p className="bcw-footer-word">{content.businessName}</p>
        <div className="bcw-footer-cols">
          <p className="bcw-footer-about">{content.description}</p>
          {links.length > 0 && <nav aria-label="Footer"><h2>Pages</h2>{links.map((link) => <a key={`footer-${link.id}`} href={link.href}>{link.label}</a>)}</nav>}
          {(address || phone || email) && <div><h2>Visit</h2>{address && <p>{address}</p>}{phone && <a href={telHref(phone)}>{phone}</a>}{email && <a href={`mailto:${email}`}>{email}</a>}</div>}
          {(socials.links.length > 0 || socials.handles.length > 0) && <div><h2>Follow</h2>{socials.links.map((link) => <a key={`${link.label}-${link.url}`} href={link.url} target="_blank" rel="noreferrer">{link.label} <span aria-hidden="true">↗</span></a>)}{socials.handles.map((handle) => <p key={handle.label}>{handle.label}: {handle.value}</p>)}</div>}
        </div>
        <div className="bcw-footer-bottom"><span>{"©"} {new Date().getFullYear()} {content.businessName}</span>{branding && <span>Powered by Habesha Sites</span>}</div>
      </div>
    </footer>
  </div>;
}
