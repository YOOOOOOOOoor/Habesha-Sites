import { useRef, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { BuiltInCafeCustomPage, BuiltInCafeFooter, BuiltInCafeHeader, BuiltInCafeReveal, type BuiltInCafeContent } from "./BuiltInCafeChrome";
import { ReferenceSafeImage } from "./ReferenceSafeImage";
import { actionHref, addressText, builtInCafeStyle, cafeNavigation, currentCafePage, isBuiltInCafeOriginalPalette, openingHoursText, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks, visibleCafeSections } from "./builtInCafeContent";
import { cafeOpenStatusLabel, cafeWeekdays, useCafeOpenStatus } from "./cafeOpenNow";
import { heritageTheme } from "./heritageTheme";
import { MenuItemPhoto } from "./MenuItemPhoto";
import { PublicLocationMap } from "./PublicLocationMap";
import { useCafeDialog } from "./useCafeDialog";
import { useStickyAfterHero } from "./useStickyAfterHero";
import "./heritageCafe.css";
import "./heritageCafeRedesign.css";
import "./heritageBelowHero.css";

type Content = CafeWebsiteContentV3;
type Section = Content["presentation"]["sections"][number];
type MenuCategory = NonNullable<Content["menu"]>["categories"][number];
type MenuItem = MenuCategory["items"][number];
type Below = { content: Content; context: PublicRendererContext; section: Section; base: string; number: string };
const heroFallback = "/assets/ethiopian-coffee-ceremony.webp";

function HeritageSection({ content, context, section, base }: { content: Content; context: PublicRendererContext; section: Section; base: string }) {
  const copy = pageSectionCopy(content, "home", section.id);
  if (section.type === "home") return <BuiltInCafeReveal><section className="heritage-hero" id={section.id}>
    <div className="heritage-hero-copy"><span className="heritage-sticker heritage-sticker--left" aria-hidden="true">BUNA<br/>BETEG</span><p className="heritage-eyebrow">{section.title} <i/> {content.businessName}</p><h1>{content.hero.title}</h1><p className="heritage-hero-description">{content.hero.description}</p>{copy?.body && <p>{copy.body}</p>}
      <div className="heritage-actions"><a className="heritage-button" href={actionHref(content.hero.primaryActionHref, "#menu")}>{content.hero.primaryActionLabel || content.menu?.title || "Explore the menu"}<span aria-hidden="true">↗</span></a>{content.hero.secondaryActionLabel && <a className="heritage-text-link" href={actionHref(content.hero.secondaryActionHref, "#contact")}>{content.hero.secondaryActionLabel}</a>}</div>
      {content.hero.supportingNote && <div className="heritage-supporting-note"><span aria-hidden="true">✦</span>{content.hero.supportingNote}</div>}
    </div><div className="heritage-hero-art"><ReferenceSafeImage className="heritage-hero-image" src={content.hero.imageUrl ? context.media.resolve(content.hero.imageUrl) : heroFallback} alt={content.hero.imageAlt || `Coffee and hospitality at ${content.businessName}`} style={{ objectPosition: content.hero.imagePosition ?? "center 55%" }}/>
      <svg className="heritage-coffee-goat" viewBox="0 0 240 260" role="img" aria-label="Illustration of a friendly goat enjoying a cup of coffee"><path d="M57 77C37 56 40 30 59 22c3 22 16 30 34 31M152 58c19-27 42-27 52-10-22 1-30 14-31 31"/><path d="M71 75c14-18 54-24 75-6l21 28-11 44c-8 27-27 43-55 43-30 0-48-22-47-50l3-38z"/><path d="M79 112c8-6 17-6 25 0m19 0c8-6 16-6 23 0M101 133c9 8 19 8 28 0m-49 42-5 26m66-22 6 24M92 93l5 3m32-3 5 3"/><path className="heritage-goat-cup" d="M126 160h71v48h-71zm71 9h14c18 0 17 29 0 29h-14M139 153c-5-12 7-12 2-23m20 23c-5-12 7-12 2-23"/></svg>
      <span className="heritage-sticker heritage-sticker--right" aria-hidden="true">ROASTED<br/>WITH CARE</span>
      {content.hero.secondaryImageUrl && <ReferenceSafeImage className="heritage-hero-detail" src={context.media.resolve(content.hero.secondaryImageUrl)} alt={content.hero.secondaryImageAlt || `${content.businessName} coffee detail`}/>}<span className="heritage-photo-caption">{content.businessName}<small>{content.description}</small></span>
    </div><div className="heritage-pattern-rule" aria-hidden="true"><span>✳</span><span>✳</span><span>✳</span><span>✳</span><span>✳</span></div>
  </section></BuiltInCafeReveal>;
  return null;
}

// ---------- Below the hero: "The ceremony table" ----------

const two = (value: number) => String(value).padStart(2, "0");
const capitalize = (value: string) => `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
const initialOf = (value: string) => value.trim().slice(0, 1).toUpperCase() || "H";
const paragraphs = (value: string) => value.split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean);
const itemPrice = (item: MenuItem) => `${item.price.amount} ${item.price.currency}`;
const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/gu, "")}`;
const domId = (value: string) => value.replace(/[^A-Za-z0-9_-]/gu, "-");
const groupLabels: Record<"drinks" | "food", string> = { drinks: "To drink", food: "To eat" };

function mapHrefOf(content: Content) {
  const contact = content.contact;
  return contact?.mapEnabled ? contact.mapUrl ?? (contact.mapCoordinates
    ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}`
    : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined) : undefined;
}

/** Whether a section below the hero renders, with the same rules as the live Heritage page. */
function heritageSectionRenders(content: Content, section: Section) {
  if (section.type === "home" || section.type === "menu") return true;
  if (section.type === "about") return Boolean(content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim())));
  if (section.type === "gallery") return Boolean(content.gallery?.images.length);
  // Café Heritage has no "Good to know" (FAQ) section: it is not rendered on the homepage or listed in the navigation.
  // Any FAQ entries already stored in the content are kept, so switching to another design still shows them.
  if (section.type === "faq") return false;
  if (section.type === "custom") {
    const custom = content.customSections?.find((item) => item.id === section.id);
    return Boolean(custom && (custom.body.trim() || custom.imageUrl));
  }
  if (section.type === "contact") {
    const contact = content.contact;
    const socials = socialLinks(content);
    return Boolean(addressText(content) || contact?.phone || contact?.email || openingHoursText(content).length || socials.links.length || socials.handles.length || mapHrefOf(content));
  }
  return false;
}

/** The links of the live Heritage header (same rules), reused by the condensed bar. */
function heritageNavigation(content: Content, base: string) {
  const hasContent = (section: Section) => section.type === "menu" ? Boolean(content.menu?.categories.length) : heritageSectionRenders(content, section);
  const configured = cafeNavigation(content).filter((link) => {
    const href = new URL(link.href, "https://preview.invalid");
    if (!href.hash) return true;
    const sectionId = decodeURIComponent(href.hash.slice(1));
    const page = content.pages.find((item) => `${base}${item.slug ? `/${item.slug}` : ""}` === href.pathname);
    if (!page) return true;
    if (page.id === "home") {
      const section = content.presentation.sections.find((item) => item.id === sectionId);
      return !section || hasContent(section);
    }
    const pageSection = page.sections.find((item) => item.id === sectionId);
    return Boolean(pageSection?.visible && pageSection.body.trim());
  });
  return content.navigation.length ? configured.map((link) => ({ id: link.id, label: link.label, href: link.href })) : content.presentation.sections
    .filter((section) => section.visible && section.type !== "custom" && hasContent(section))
    .map((section) => ({ id: section.id, label: section.navLabel || section.title, href: `${base}#${section.id}` }));
}

function Ornament() {
  return <span className="hb-orn" aria-hidden="true"><i />✳<i /></span>;
}

function Head({ kicker, title, intro, id }: { kicker: string; title: string; intro?: string; id: string }) {
  return <header className="hb-head"><p className="hb-kicker">{kicker}</p><Ornament /><h2 id={id}>{title}</h2>{intro && <p className="hb-intro">{intro}</p>}</header>;
}

function Woven({ letter, label, large }: { letter: string; label?: string; large?: boolean }) {
  return <span className={`hb-woven${large ? " hb-woven--large" : ""}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <b aria-hidden="true">{letter}</b>{large && label && <span aria-hidden="true">{label}</span>}
  </span>;
}

function Body({ text, className }: { text?: string; className?: string }) {
  if (!text?.trim()) return null;
  return <>{paragraphs(text).map((part, index) => <p className={className} key={index}>{part}</p>)}</>;
}

type TastingItem = { item: MenuItem; category: MenuCategory };

function Menu({ content, context, section, base, number }: Below) {
  const resolve = context.media.resolve;
  const copy = pageSectionCopy(content, "home", section.id);
  const categories = content.menu?.categories ?? [];
  const featured = content.featuredMenu.enabled ? categories.flatMap((category) => category.items.filter((item) => item.featured).map((item) => ({ item, category }))).slice(0, 3) : [];
  const featuredProducts = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
  const tasting = useCafeDialog<TastingItem>();
  const typed = categories.some((category) => category.type);
  const groups = typed
    ? (["drinks", "food", undefined] as const).map((type) => ({ type, label: type ? groupLabels[type] : undefined, categories: categories.filter((category) => category.type === type) })).filter((group) => group.categories.length)
    : [{ type: undefined, label: undefined, categories }];
  const openItem = (entry: TastingItem) => (event: ReactMouseEvent<HTMLButtonElement>) => tasting.open(entry, event.currentTarget);
  const current = tasting.value;

  return <section className="hb-menu" id={section.id} aria-labelledby="hb-menu-title">
    {featured.length > 0 && <div className="hb-featured" id="hb-favourites">
      <header className="hb-head hb-head--band"><p className="hb-kicker">{content.featuredMenu.title || "House selection"}</p><Ornament />{content.featuredMenu.intro && <p className="hb-intro">{content.featuredMenu.intro}</p>}</header>
      <div className="hb-arches">{featured.map(({ item, category }) => <article className="hb-arch-card" key={`${category.id}:${item.id}`}>
        <div className="hb-arch"><MenuItemPhoto src={item.imageUrl ? resolve(item.imageUrl) : undefined} alt={item.imageAlt || item.name} width={480} height={600} fallback={<Woven letter={initialOf(item.name)} label={`${item.name}: no photo for this item`} />} /></div>
        <p className="hb-kicker">{category.name}</p><h3>{item.name}</h3>{item.description && <p>{item.description}</p>}<b className="hb-price">{itemPrice(item)}</b>
      </article>)}</div>
    </div>}
    <div className="hb-menu-in">
      <div className="hb-menu-card" id="hb-menu-card">
        <Head kicker={`${number} · ${section.title}`} title={content.menu?.title || section.title} intro={content.menu?.intro || copy?.body || undefined} id="hb-menu-title" />
        {categories.length > 1 && <nav className="hb-menu-jump" aria-label={`${content.menu?.title || section.title} categories`}>{categories.map((category, index) => <span key={category.id}>{index > 0 && <span aria-hidden="true">·</span>}<a href={`#hb-cat-${domId(category.id)}`}>{category.name}</a></span>)}</nav>}
        {categories.length > 0 ? groups.map((group) => <div className="hb-menu-group" key={group.type ?? "all"}>
          {group.label && <p className="hb-group-label"><i />{group.label}<i /></p>}
          <div className={`hb-menu-cols${group.categories.length === 1 ? " hb-menu-cols--single" : ""}`}>{group.categories.map((category) => <section className="hb-cat" id={`hb-cat-${domId(category.id)}`} key={category.id} aria-labelledby={`hb-cat-${domId(category.id)}-title`}>
            <h3 id={`hb-cat-${domId(category.id)}-title`}>{category.name}</h3>{category.description && <p className="hb-cat-desc">{category.description}</p>}
            {category.items.length > 0 ? <ul>{category.items.map((item) => <li key={`${category.id}:${item.id}`}><button type="button" className="hb-row" aria-haspopup="dialog" aria-controls="hb-taste" onClick={openItem({ item, category })}>
              <span className="hb-thumb"><MenuItemPhoto src={item.imageUrl ? resolve(item.imageUrl) : undefined} alt="" width={60} height={78} fallback={<Woven letter={initialOf(item.name)} />} /></span>
              <span className="hb-row-text"><span className="hb-item-line"><span className="hb-item-name">{item.name}</span><i aria-hidden="true" /><b>{itemPrice(item)}</b></span>{item.description && <span className="hb-row-desc">{item.description}</span>}</span>
            </button></li>)}</ul> : <p className="hb-empty">New selections coming soon.</p>}
          </section>)}</div>
        </div>) : <p className="hb-empty">Our menu is being prepared. Please contact us for today’s selection.</p>}
      </div>
      {content.productCatalog.showFeaturedOnHome && featuredProducts.length > 0 && <div className="hb-products">
        <Head kicker="To take home" title={content.productCatalog.title} intro={content.productCatalog.description || undefined} id="hb-products-title" />
        <div className="hb-product-row">{featuredProducts.map((product) => <a className="hb-product" href={`${base}/products/${product.slug}`} key={product.id}>
          <span className="hb-arch"><MenuItemPhoto src={product.images[0] ? resolve(product.images[0].imageUrl) : undefined} alt={product.images[0]?.alt ?? product.name} width={480} height={600} fallback={<Woven letter={initialOf(product.name)} label={product.name} />} /></span>
          <strong>{product.name}</strong>{product.shortDescription && <span>{product.shortDescription}</span>}<b className="hb-price">{product.salePrice ?? product.price} {content.productCatalog.currency}</b>
        </a>)}</div>
      </div>}
    </div>
    <dialog ref={tasting.dialogRef} className="hb-taste" id="hb-taste" aria-labelledby="hb-taste-name" aria-describedby={current?.item.description ? "hb-taste-desc" : undefined}>
      <div className="hb-taste-in">
        <button type="button" className="hb-taste-close" autoFocus aria-label="Close" onClick={tasting.close}><span aria-hidden="true">×</span></button>
        <figure className="hb-taste-arch">{current && <MenuItemPhoto key={`${current.category.id}:${current.item.id}`} src={current.item.imageUrl ? resolve(current.item.imageUrl) : undefined} alt={current.item.imageAlt || current.item.name} width={600} height={800} loading="eager" fallback={<Woven letter={initialOf(current.item.name)} label="No photo for this item" large />} />}</figure>
        <div className="hb-taste-copy">
          {current?.category.type && <p className="hb-group-label"><i />{groupLabels[current.category.type]}<i /></p>}
          <h3 id="hb-taste-name">{current?.item.name ?? ""}</h3>
          {current && <p className="hb-taste-cat">{current.category.name}</p>}
          <Ornament />
          {current?.item.description && <p className="hb-taste-desc" id="hb-taste-desc">{current.item.description}</p>}
          {current && <p className="hb-taste-price"><span>Price</span><i aria-hidden="true" /><b>{itemPrice(current.item)}</b></p>}
        </div>
      </div>
    </dialog>
  </section>;
}

function Story({ content, context, section, number }: Below) {
  const about = content.about!;
  const copy = pageSectionCopy(content, "home", section.id);
  const details = about.details?.filter((detail) => detail.trim()) ?? [];
  return <section className="hb-story" id={section.id} aria-labelledby="hb-story-title">
    <figure className="hb-story-figure">
      <div className="hb-arch hb-arch--tall"><MenuItemPhoto src={about.imageUrl ? context.media.resolve(about.imageUrl) : undefined} alt={about.imageAlt || `${content.businessName} story`} width={640} height={896} fallback={<Woven letter={initialOf(content.businessName)} label={`${content.businessName} story image unavailable`} large />} /></div>
      {about.imageUrl && about.imageAlt && <figcaption>{about.imageAlt}</figcaption>}
      <span className="hb-seal" aria-hidden="true"><b>{initialOf(content.businessName)}</b>✳</span>
    </figure>
    <div className="hb-story-copy">
      <p className="hb-kicker">{number} · {section.title}</p>
      <h2 id="hb-story-title">{about.title || section.title}</h2>
      <Body text={about.story} className="hb-story-lead" />
      {about.supportingDescription && <blockquote>{about.supportingDescription}</blockquote>}
      <Body text={copy?.body} />
      {details.length > 0 && <ul className="hb-ways">{details.map((detail, index) => <li key={`${index}-${detail}`}><span aria-hidden="true">✳</span>{detail}</li>)}</ul>}
    </div>
  </section>;
}

function Gallery({ content, context, section, number }: Below) {
  const gallery = content.gallery!;
  const copy = pageSectionCopy(content, "home", section.id);
  const few = gallery.images.length < 6;
  return <section className="hb-gallery" id={section.id} aria-labelledby="hb-gallery-title">
    <Head kicker={`${number} · ${section.title}`} title={gallery.title || section.title} intro={gallery.intro || copy?.body || undefined} id="hb-gallery-title" />
    <div className={`hb-collage${few ? " hb-collage--few" : ""}`}>{gallery.images.map((image, index) => <figure className={`hb-tile hb-tile--${(index % 6) + 1}`} key={image.id}>
      <div><MenuItemPhoto src={context.media.resolve(image.imageUrl)} alt={image.alt} width={800} height={800} fallback={<Woven letter={initialOf(content.businessName)} label={image.alt} />} /></div>
      {image.caption && <figcaption>{image.caption}</figcaption>}
    </figure>)}</div>
  </section>;
}

function Faq({ content, section }: Below) {
  const copy = pageSectionCopy(content, "home", section.id);
  return <section className="hb-faq" id={section.id} aria-labelledby="hb-faq-title">
    <Head kicker={section.title} title={content.faq!.title || section.title} intro={copy?.body || undefined} id="hb-faq-title" />
    <div className="hb-faq-list">{content.faq!.questions.map((item) => <details key={item.id}><summary>{item.question}<span aria-hidden="true">+</span></summary><p>{item.answer}</p></details>)}</div>
  </section>;
}

function Custom({ content, context, section }: Below) {
  const custom = content.customSections!.find((item) => item.id === section.id)!;
  return <section className={`hb-custom${custom.imageUrl ? " hb-custom--image" : ""}`} id={section.id} aria-labelledby={`${domId(section.id)}-title`}>
    <div className="hb-custom-copy"><p className="hb-kicker">{section.title}</p><Ornament /><h2 id={`${domId(section.id)}-title`}>{custom.title}</h2><Body text={custom.body} /></div>
    {custom.imageUrl && <div className="hb-arch"><MenuItemPhoto src={context.media.resolve(custom.imageUrl)} alt={custom.imageAlt || custom.title} width={640} height={800} fallback={<Woven letter={initialOf(custom.title)} label={custom.imageAlt || custom.title} />} /></div>}
  </section>;
}

function Visit({ content, section, number }: Below) {
  const contact = content.contact;
  const status = useCafeOpenStatus(contact?.openingHours);
  const address = addressText(content);
  const socials = socialLinks(content);
  const mapHref = mapHrefOf(content);
  const copy = pageSectionCopy(content, "home", section.id);
  const hours = cafeWeekdays.flatMap((day) => contact?.openingHours?.find((entry) => entry.day === day) ?? []);
  const parts = address ? address.split(", ") : [];
  const heading = contact?.mapAddress?.trim() || parts[0] || content.businessName;
  const rest = contact?.mapAddress?.trim() ? address : parts.slice(1).join(", ");
  const map = contact?.mapEnabled && contact.mapCoordinates ? contact.mapCoordinates : undefined;
  return <section className="hb-visit" id={section.id} aria-labelledby="hb-visit-title">
    {section.id !== "contacts" && <span id="contacts" className="hb-anchor" aria-hidden="true" />}
    <div className={`hb-visit-card${hours.length ? "" : " hb-visit-card--no-hours"}${map ? " hb-visit-card--map" : ""}`}>
      <div className="hb-visit-info">
        <p className="hb-kicker">{number} · {section.title}</p>
        <h2 id="hb-visit-title">{heading}</h2>
        {rest && <p className="hb-visit-address">{rest}</p>}
        <Body text={copy?.body || undefined} className="hb-visit-note" />
        {(contact?.phone || mapHref) && <div className="hb-visit-actions">
          {contact?.phone && <a className="hb-btn" href={telHref(contact.phone)}>Call {contact.phone}</a>}
          {mapHref && <a className="hb-btn hb-btn--ghost" href={mapHref} target="_blank" rel="noreferrer">Get directions <span aria-hidden="true">↗</span></a>}
        </div>}
        {(contact?.email || socials.links.length > 0 || socials.handles.length > 0) && <p className="hb-visit-meta">
          {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
          {socials.links.map((link) => <a key={`${link.label}-${link.url}`} href={link.url} target="_blank" rel="noreferrer">{link.label} <span aria-hidden="true">↗</span></a>)}
          {socials.handles.map((handle) => <span key={handle.label}>{handle.label} {handle.value}</span>)}
        </p>}
      </div>
      {hours.length > 0 && <div className="hb-hours">
        <p className="hb-group-label"><i />Opening hours<i /></p>
        {status && <p className={`hb-status${status.isOpen ? " is-open" : ""}`} role="status"><span aria-hidden="true" />{cafeOpenStatusLabel(status)}</p>}
        <dl>{hours.map((entry) => <div key={entry.day} className={status?.today === entry.day ? "is-today" : undefined}><dt>{capitalize(entry.day)}{status?.today === entry.day && <em> today</em>}</dt><i aria-hidden="true" /><dd>{entry.closed || !entry.opensAt || !entry.closesAt ? "Closed" : `${entry.opensAt}–${entry.closesAt}`}</dd></div>)}</dl>
      </div>}
      {map && <div className="hb-map-arch"><PublicLocationMap location={map} label={contact?.mapAddress?.trim() || address || content.businessName} /></div>}
    </div>
  </section>;
}

function HeritageBelowSection(props: Below) {
  const { section } = props;
  const body = section.type === "menu" ? <Menu {...props} />
    : section.type === "about" ? <Story {...props} />
      : section.type === "gallery" ? <Gallery {...props} />
        : section.type === "faq" ? <Faq {...props} />
          : section.type === "custom" ? <Custom {...props} />
            : section.type === "contact" ? <Visit {...props} /> : null;
  return body ? <BuiltInCafeReveal>{body}</BuiltInCafeReveal> : null;
}

function Monogram({ content, context }: { content: Content; context: PublicRendererContext }) {
  return content.logo?.imageUrl
    ? <img className="hb-mono hb-mono--logo" src={context.media.resolve(content.logo.imageUrl)} alt="" width={48} height={48} />
    : <span className="hb-mono" aria-hidden="true">{initialOf(content.businessName)}</span>;
}

/** The condensed bar (D3): server-rendered hidden and inert, shown once the hero leaves the screen. */
function StickyBar({ content, context, base }: { content: Content; context: PublicRendererContext; base: string }) {
  const barRef = useRef<HTMLDivElement>(null);
  const shown = useStickyAfterHero(barRef, ".heritage-site", ".heritage-hero");
  const sheet = useCafeDialog<true>();
  const links = heritageNavigation(content, base);
  const half = Math.ceil(links.length / 2);
  const address = addressText(content);
  const phone = content.contact?.phone;
  const link = (item: { id: string; label: string; href: string }) => <a key={item.id} href={item.href}>{item.label}</a>;
  return <>
    <div ref={barRef} className={`hb-bar${shown ? " is-shown" : ""}`} inert={!shown} data-state={shown ? "shown" : "hidden"}>
      <nav className="hb-bar-nav" aria-label={`${content.businessName} sections`}>{links.slice(0, half).map(link)}</nav>
      <a className="hb-bar-brand" href={base} aria-label={`${content.businessName} home`}><Monogram content={content} context={context} /><b>{content.businessName}</b></a>
      <nav className="hb-bar-nav hb-bar-nav--end" aria-label={`More ${content.businessName} sections`}>{links.slice(half).map(link)}</nav>
      <button type="button" className="hb-bar-toggle" aria-haspopup="dialog" aria-controls="hb-sheet" onClick={(event) => sheet.open(true, event.currentTarget)}>Menu</button>
    </div>
    <dialog ref={sheet.dialogRef} className="hb-sheet" id="hb-sheet" aria-label={`${content.businessName} navigation`}>
      <button type="button" className="hb-taste-close" autoFocus aria-label="Close" onClick={sheet.close}><span aria-hidden="true">×</span></button>
      <Monogram content={content} context={context} />
      <nav aria-label={`${content.businessName} navigation`}>{links.map((item) => <a key={item.id} href={item.href} onClick={sheet.close}>{item.label}</a>)}</nav>
      <Ornament />
      {(address || phone) && <p>{address}{address && phone && <br />}{phone && <a href={telHref(phone)}>{phone}</a>}</p>}
    </dialog>
  </>;
}

function HeritageFooter({ content, context }: { content: Content; context: PublicRendererContext }) {
  const contact = content.contact;
  const address = addressText(content);
  const socials = socialLinks(content);
  const mapHref = mapHrefOf(content);
  const visit = Boolean(address || mapHref);
  const talk = Boolean(contact?.phone || contact?.email);
  const follow = socials.links.length > 0 || socials.handles.length > 0;
  return <footer className="hb-footer">
    <Monogram content={content} context={context} />
    <p className="hb-footer-name">{content.businessName}</p>
    {content.description && <p className="hb-footer-line">{content.description}</p>}
    <div className="hb-weave" aria-hidden="true" />
    {(visit || talk || follow) && <div className="hb-footer-cols">
      {visit && <div><b>Visit</b>{address && <span>{address}</span>}{mapHref && <a href={mapHref} target="_blank" rel="noreferrer">Get directions ↗</a>}</div>}
      {talk && <div><b>Talk to us</b>{contact?.phone && <a href={telHref(contact.phone)}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}</div>}
      {follow && <div><b>Follow</b>{socials.links.map((item) => <a key={`${item.label}-${item.url}`} href={item.url} target="_blank" rel="noreferrer">{item.label} ↗</a>)}{socials.handles.map((item) => <span key={item.label}>{item.label}: {item.value}</span>)}</div>}
    </div>}
    <p className="hb-footer-bottom">© {new Date().getFullYear()} {content.businessName}{content.seo.title && content.seo.title !== content.businessName ? ` · ${content.seo.title}` : ""}</p>
  </footer>;
}

function HeritageProductRoutes({ content, context, base, path }: { content: Content; context: PublicRendererContext; base: string; path: string }) {
  const cleanPath = new URL(path, "https://preview.invalid").pathname.replace(/\/+$/u, "");
  const productsPath = `${base}/products`;
  const products = content.productCatalog.products.filter((product) => product.publicationStatus === "published");
  const slug = cleanPath.startsWith(`${productsPath}/`) ? cleanPath.slice(productsPath.length + 1) : "";
  const product = products.find((item) => item.slug === slug);
  const inquiry = product ? productInquiryHref(content, product.name) : undefined;
  if (cleanPath !== productsPath && !product) return null;
  return <main className="heritage-site" data-template-renderer="cafe-heritage" data-color-palette={isBuiltInCafeOriginalPalette(content, "heritage") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "heritage")}><BuiltInCafeHeader content={content} context={context} prefix="heritage" base={base}/>
    {product ? <article className="heritage-product-detail"><div>{product.images.map((image) => <ReferenceSafeImage key={image.id} src={context.media.resolve(image.imageUrl)} alt={image.alt}/>)}</div><section><p className="heritage-eyebrow">{content.businessName} / {product.availability}</p><h1>{product.name}</h1><p>{product.description}</p><strong>{product.salePrice ?? product.price} {content.productCatalog.currency}</strong>{product.colors.length > 0 && <p>{product.colors.join(" · ")}</p>}{product.variants.map((variant) => <p key={variant.id}>{variant.name}: {variant.options.join(", ")}</p>)}{product.specifications.map((spec) => <p key={spec.name}>{spec.name}: {spec.value}</p>)}{inquiry && <a className="heritage-button" href={inquiry}>Ask about {product.name} ↗</a>}</section></article>
      : <section className="heritage-product-list"><p className="heritage-eyebrow">{content.businessName}</p><h1>{content.productCatalog.title}</h1><p>{content.productCatalog.description}</p>{publishedProductGroups(content).map((group) => <section key={group.id}><h2>{group.name}</h2><div>{group.products.map((item) => <a className="heritage-product-card" href={`${productsPath}/${item.slug}`} key={item.id}><ReferenceSafeImage src={context.media.resolve(item.images[0]!.imageUrl)} alt={item.images[0]!.alt}/><strong>{item.name}</strong><span>{item.shortDescription}</span><b>{item.salePrice ?? item.price} {content.productCatalog.currency}</b></a>)}</div></section>)}</section>}
    <BuiltInCafeFooter content={content} prefix="heritage"/>
  </main>;
}

export function HeritageCafeRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="heritage-site"><h1>Heritage</h1><p>This café preview is unavailable.</p></main>;
  const content: BuiltInCafeContent = parsed.data;
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const productPage = HeritageProductRoutes({ content, context, base, path: context.navigation.path });
  if (productPage) return productPage;
  const page = currentCafePage(content, context.navigation.path);
  if (page.id !== "home") return <BuiltInCafeCustomPage content={content} context={context} prefix="heritage" base={base} page={page} style={builtInCafeStyle(content, "heritage")}/>;
  const home = content.pages.find((item) => item.id === "home");
  const known = new Set(content.presentation.sections.map((section) => section.id));
  const extraSections = home?.sections.filter((section) => section.visible && section.body.trim() && !known.has(section.id)) ?? [];
  const theme = heritageTheme(content);
  const below = visibleCafeSections(content).filter((section) => section.type !== "home" && heritageSectionRenders(content, section));
  const numberOf = (section: Section) => two(below.indexOf(section) + 1);
  return <main className="heritage-site" data-template-renderer="cafe-heritage" data-color-palette={isBuiltInCafeOriginalPalette(content, "heritage") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={{ ...builtInCafeStyle(content, "heritage"), ...theme.style } as CSSProperties}>
    <BuiltInCafeHeader content={content} context={context} prefix="heritage" base={base}/>
    <div className="heritage-social-links" aria-label={`${content.businessName} social links`}>{socialLinks(content).links.map((link) => <a key={`${link.label}-${link.url}`} href={link.url} rel="noreferrer" target="_blank" aria-label={link.label}>{link.label.slice(0, 1)}</a>)}</div>
    {visibleCafeSections(content).map((section) => section.type === "home"
      ? <HeritageSection key={section.id} content={content} context={context} section={section} base={base}/>
      : heritageSectionRenders(content, section) ? <HeritageBelowSection key={section.id} content={content} context={context} section={section} base={base} number={numberOf(section)}/> : null)}
    {extraSections.map((section) => <BuiltInCafeReveal key={section.id}><section className="hb-custom" id={section.id} aria-labelledby={`${domId(section.id)}-title`}><div className="hb-custom-copy"><p className="hb-kicker">{content.businessName}</p><Ornament /><h2 id={`${domId(section.id)}-title`}>{section.title}</h2><Body text={section.body} /></div></section></BuiltInCafeReveal>)}
    {context.actions.publicReviews && <div className="heritage-reviews">{context.actions.publicReviews}</div>}
    <StickyBar content={content} context={context} base={base}/>
    <HeritageFooter content={content} context={context}/>
  </main>;
}
