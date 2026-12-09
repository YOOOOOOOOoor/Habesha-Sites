import { useState, type CSSProperties, type ReactNode } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { addressText, cafeNavigation, isBuiltInCafeOriginalPalette, openingHoursText, socialLinks } from "./builtInCafeContent";
import { ReferenceSafeImage } from "./ReferenceSafeImage";

export type BuiltInCafeContent = CafeWebsiteContentV3;
export type CafeDesignPrefix = "urban" | "heritage" | "bc";

function sectionHasContent(content: BuiltInCafeContent, section: BuiltInCafeContent["presentation"]["sections"][number]) {
  if (section.type === "home") return true;
  if (section.type === "menu") return Boolean(content.menu?.categories.length);
  if (section.type === "about") return Boolean(content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim())));
  if (section.type === "gallery") return Boolean(content.gallery?.images.length);
  if (section.type === "faq") return Boolean(content.faq?.questions.length);
  if (section.type === "custom") {
    const custom = content.customSections?.find((item) => item.id === section.id);
    return Boolean(custom && (custom.body.trim() || custom.imageUrl));
  }
  const contact = content.contact;
  return Boolean(contact && (addressText(content) || contact.phone || contact.email || contact.openingHours?.length || contact.socialLinks?.length || contact.mapEnabled && (contact.mapUrl || contact.mapAddress || contact.mapCoordinates) || contact.socialHandles?.instagram || contact.socialHandles?.facebook || contact.socialHandles?.whatsapp));
}

export function BuiltInCafeHeader({ content, context, prefix, base }: {
  content: BuiltInCafeContent;
  context: PublicRendererContext;
  prefix: CafeDesignPrefix;
  base: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const configured = cafeNavigation(content).filter((link) => {
    const href = new URL(link.href, "https://preview.invalid");
    if (!href.hash) return true;
    const sectionId = decodeURIComponent(href.hash.slice(1));
    const page = content.pages.find((item) => `${base}${item.slug ? `/${item.slug}` : ""}` === href.pathname);
    if (!page) return true;
    if (page.id === "home") {
      const section = content.presentation.sections.find((item) => item.id === sectionId);
      return !section || sectionHasContent(content, section);
    }
    const pageSection = page.sections.find((item) => item.id === sectionId);
    return Boolean(pageSection?.visible && pageSection.body.trim());
  });
  const links = content.navigation.length ? configured : content.presentation.sections
    .filter((section) => section.visible && section.type !== "custom" && sectionHasContent(content, section))
    .map((section) => ({ id: section.id, label: section.navLabel || section.title, href: `${base}#${section.id}` }));
  const wordmark = content.logo?.imageUrl
    ? <ReferenceSafeImage className={`${prefix}-logo`} alt={content.logo.imageAlt ?? content.businessName} src={context.media.resolve(content.logo.imageUrl)}/>
    : <span className={`${prefix}-monogram`} aria-hidden="true">{content.businessName.trim().slice(0, 1).toUpperCase()}</span>;

  return <header className={`${prefix}-header`}>
    <a className={`${prefix}-wordmark`} href={base} aria-label={`${content.businessName} home`}>
      {wordmark}<span>{content.businessName}<small>{content.description}</small></span>
    </a>
    <button className={`${prefix}-menu-toggle`} type="button" aria-expanded={menuOpen} aria-controls={`${prefix}-navigation`} onClick={() => setMenuOpen((open) => !open)}>
      <span>{menuOpen ? "Close" : "Menu"}</span><span aria-hidden="true">{menuOpen ? "−" : "+"}</span>
    </button>
    <nav id={`${prefix}-navigation`} className={`${prefix}-navigation${menuOpen ? ` ${prefix}-navigation--open` : ""}`} aria-label={`${content.businessName} navigation`}>
      {links.map((link) => <a key={link.id} href={link.href} onClick={() => setMenuOpen(false)}>{link.label}<span aria-hidden="true">↗</span></a>)}
    </nav>
  </header>;
}

export function BuiltInCafeFooter({ content, prefix }: { content: BuiltInCafeContent; prefix: CafeDesignPrefix }) {
  const address = addressText(content);
  const hours = openingHoursText(content);
  const socials = socialLinks(content);
  const contact = content.contact;
  const mapHref = contact?.mapEnabled
    ? contact.mapUrl ?? (contact.mapCoordinates
      ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}`
      : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined)
    : undefined;

  return <footer className={`${prefix}-footer`}>
    <div className={`${prefix}-footer-main`}>
      <div className={`${prefix}-footer-intro`}><p className={`${prefix}-eyebrow`}>{content.businessName}</p><h2>{contact?.mapAddress || address || content.description}</h2></div>
      <div className={`${prefix}-footer-details`}>
        {contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}
        {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
        {hours.map((item) => <span key={item.day}><b>{item.day}</b> {item.value}</span>)}
        {mapHref && <a href={mapHref} rel="noreferrer" target="_blank">Get directions ↗</a>}
        {socials.links.map((item) => <a key={`${item.label}-${item.url}`} href={item.url} rel="noreferrer" target="_blank">{item.label} ↗</a>)}
        {socials.handles.map((item) => <span key={item.label}>{item.label}: {item.value}</span>)}
      </div>
    </div>
    <div className={`${prefix}-footer-bottom`}><strong>{content.businessName}</strong><span>{content.seo.title}</span><span>© {new Date().getFullYear()} {content.businessName}</span></div>
  </footer>;
}

export function BuiltInCafeCustomPage({ content, context, prefix, base, page, style }: {
  content: BuiltInCafeContent;
  context: PublicRendererContext;
  prefix: CafeDesignPrefix;
  base: string;
  page: BuiltInCafeContent["pages"][number];
  style?: CSSProperties;
}) {
  return <main className={`${prefix}-site`} data-template-renderer={prefix === "bc" ? "butter-crumb" : `cafe-${prefix}`} data-color-palette={isBuiltInCafeOriginalPalette(content, prefix) ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={style ?? { colorScheme: content.presentation.mode }}>
    <BuiltInCafeHeader content={content} context={context} prefix={prefix} base={base}/>
    <article className={`${prefix}-page`}><p className={`${prefix}-eyebrow`}>{content.businessName}</p><h1>{page.title}</h1>
      {page.sections.filter((section) => section.visible && section.body.trim()).map((section, index) => <section key={section.id}><span>{String(index + 1).padStart(2, "0")}</span><div><h2>{section.title}</h2><p>{section.body}</p></div></section>)}
    </article>
    <BuiltInCafeFooter content={content} prefix={prefix}/>
  </main>;
}

export function BuiltInCafeReveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <PublicEntranceReveal className={className}>{children}</PublicEntranceReveal>;
}
