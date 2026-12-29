import { Fragment, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { BuiltInCafeCustomPage, BuiltInCafeFooter, BuiltInCafeHeader, BuiltInCafeReveal, type BuiltInCafeContent } from "./BuiltInCafeChrome";
import { ReferenceSafeImage } from "./ReferenceSafeImage";
import { actionHref, addressText, builtInCafeStyle, cafeNavigation, currentCafePage, isBuiltInCafeOriginalPalette, openingHoursText, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks, visibleCafeSections } from "./builtInCafeContent";
import { cafeOpenStatusLabel, cafeWeekdays, useCafeOpenStatus } from "./cafeOpenNow";
import { MenuItemPhoto } from "./MenuItemPhoto";
import { PublicLocationMap } from "./PublicLocationMap";
import { urbanTheme } from "./urbanTheme";
import { useCafeDialog } from "./useCafeDialog";
import { useStickyAfterHero } from "./useStickyAfterHero";
import "./urbanCafe.css";
import "./urbanCafeRedesign.css";
import "./urbanBelowHero.css";

type Content = CafeWebsiteContentV3;
type Section = Content["presentation"]["sections"][number];
const heroFallback = "/assets/templates/butter-crumb/baker-workspace.webp";

function UrbanSection({ content, context, section, base }: { content: Content; context: PublicRendererContext; section: Section; base: string }) {
  const copy = pageSectionCopy(content, "home", section.id);
  if (section.type === "home") return <BuiltInCafeReveal><section className="urban-hero" id={section.id} data-headline={content.hero.title}>
    <div className="urban-hero-copy"><p className="urban-eyebrow">{section.title} <span>— {content.businessName}</span></p><h1>{content.hero.title}</h1><p className="urban-hero-description">{content.hero.description}</p>{copy?.body && <p className="urban-hero-note">{copy.body}</p>}
      <div className="urban-actions"><a className="urban-button" href={actionHref(content.hero.primaryActionHref, "#menu")}>{content.hero.primaryActionLabel || content.menu?.title || "Explore the menu"}<span aria-hidden="true">↗</span></a>{content.hero.secondaryActionLabel && <a className="urban-text-link" href={actionHref(content.hero.secondaryActionHref, "#contact")}>{content.hero.secondaryActionLabel} ↗</a>}</div>
      {content.hero.supportingNote && <p className="urban-supporting-note">{content.hero.supportingNote}</p>}
    </div>
    <div className="urban-hero-art"><ReferenceSafeImage className="urban-hero-image" src={content.hero.imageUrl ? context.media.resolve(content.hero.imageUrl) : heroFallback} alt={content.hero.imageAlt || `${content.businessName} café interior`} style={{ objectPosition: content.hero.imagePosition ?? "center 55%" }}/>
      {content.hero.secondaryImageUrl && <ReferenceSafeImage className="urban-hero-inset" src={context.media.resolve(content.hero.secondaryImageUrl)} alt={content.hero.secondaryImageAlt || `${content.businessName} coffee detail`}/>}
      <span className="urban-image-index">01 <i/> {content.businessName}</span>
    </div><span className="urban-hero-side-note" aria-hidden="true">COFFEE / FOOD / PEOPLE</span>
  </section></BuiltInCafeReveal>;
  return null;
}

// ---------- Below the hero: "Street poster" ----------

type MenuCategory = NonNullable<Content["menu"]>["categories"][number];
type MenuItem = MenuCategory["items"][number];
type Below = { content: Content; context: PublicRendererContext; section: Section; base: string; number: string; featuredNumber?: string };
type BoardItem = { item: MenuItem; category: MenuCategory; categoryNumber: string };

const two = (value: number) => String(value).padStart(2, "0");
const capitalize = (value: string) => `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
const initialOf = (value: string) => value.trim().slice(0, 1).toUpperCase() || "U";
const paragraphs = (value: string) => value.split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean);
const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/gu, "")}`;
const domId = (value: string) => value.replace(/[^A-Za-z0-9_-]/gu, "-");
const fromLabels: Record<"drinks" | "food", string> = { drinks: "From the bar", food: "From the kitchen" };

/** House favourites shown above the menu board: featured menu items, at most three. */
function featuredItemsOf(content: Content) {
  const categories = content.menu?.categories ?? [];
  return content.featuredMenu.enabled ? categories.flatMap((category) => category.items.filter((item) => item.featured).map((item) => ({ item, category }))).slice(0, 3) : [];
}

/** The longest word of a heading, so poster headlines shrink to fit their column instead of being cut off. */
const longestWord = (value: string) => Math.max(4, ...value.split(/\s+/u).map((word) => word.length));

function mapHrefOf(content: Content) {
  const contact = content.contact;
  return contact?.mapEnabled ? contact.mapUrl ?? (contact.mapCoordinates
    ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}`
    : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined) : undefined;
}

/** Whether a section below the hero renders, with the same rules as the live Urban page. */
function urbanSectionRenders(content: Content, section: Section) {
  if (section.type === "home" || section.type === "menu") return true;
  if (section.type === "about") return Boolean(content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim())));
  if (section.type === "gallery") return Boolean(content.gallery?.images.length);
  // This template has no Questions (FAQ) section: it is not rendered or listed in the navigation.
  // Stored FAQ entries are kept, so switching to another design still shows them.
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

/** The links of the live Urban header (same rules), reused by the condensed bar, its sheet and the footer. */
function urbanNavigation(content: Content, base: string) {
  const hasContent = (section: Section) => section.type === "menu" ? Boolean(content.menu?.categories.length) : urbanSectionRenders(content, section);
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

function Body({ text, className }: { text?: string; className?: string }) {
  if (!text?.trim()) return null;
  return <>{paragraphs(text).map((part, index) => <p className={className} key={index}>{part}</p>)}</>;
}

/** The designed fallback when an item has no photo (or it fails to load): a halftone type tile. */
function TypeTile({ letter, label, large }: { letter: string; label?: string; large?: boolean }) {
  return <span className={`ux-type${large ? " ux-type--large" : ""}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <b aria-hidden="true">{letter}</b>{large && <span aria-hidden="true">No photo yet</span>}
  </span>;
}

function Ticker({ words }: { words: string[] }) {
  if (!words.length) return null;
  const run = [...words, ...words, ...words, ...words];
  return <div className="ux-ticker" aria-hidden="true"><div className="ux-ticker-track">{[0, 1].map((copy) => <span className="ux-ticker-run" key={copy}>{run.map((word, index) => <span key={index}><span>{word}</span><b>✳</b></span>)}</span>)}</div></div>;
}

function Menu({ content, context, section, base, number, featuredNumber }: Below) {
  const resolve = context.media.resolve;
  const copy = pageSectionCopy(content, "home", section.id);
  const categories = content.menu?.categories ?? [];
  const featured = featuredItemsOf(content);
  const featuredProducts = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
  const [filter, setFilter] = useState("all");
  // The category filters only work with JavaScript, so they appear after hydration; the server renders every category.
  const [interactive, setInteractive] = useState(false);
  useEffect(() => setInteractive(true), []);
  const poster = useCafeDialog<BoardItem>();
  const current = poster.value;
  const openItem = (entry: BoardItem) => (event: ReactMouseEvent<HTMLButtonElement>) => poster.open(entry, event.currentTarget);
  const title = content.menu?.title || section.title;

  return <section className="ux-menu" id={section.id} aria-labelledby="ux-menu-title">
    <Ticker words={categories.map((category) => category.name)} />
    {featured.length > 0 && <div className="ux-featured" id="ux-favourites" role="region" aria-labelledby="ux-featured-title">
      <header className="ux-head"><p className="ux-kicker">{featuredNumber ? `${featuredNumber} / ` : ""}{content.featuredMenu.title || "House favourites"}</p><h2 id="ux-featured-title">On the bar<br />right now</h2>{content.featuredMenu.intro && <p className="ux-intro">{content.featuredMenu.intro}</p>}</header>
      <div className={`ux-featured-grid ux-featured-grid--${featured.length}`}>{featured.map(({ item, category }, index) => <article className="ux-poster-card" key={`${category.id}:${item.id}`}>
        <div className="ux-poster-photo"><MenuItemPhoto src={item.imageUrl ? resolve(item.imageUrl) : undefined} alt={item.imageAlt || item.name} width={640} height={544} fallback={<TypeTile letter={initialOf(item.name)} label={`${item.name}: no photo for this item`} />} /><span className="ux-big-num" aria-hidden="true">{two(index + 1)}</span></div>
        <div className="ux-poster-copy"><p className="ux-kicker">{category.name}</p><h3>{item.name}</h3>{item.description && <p>{item.description}</p>}<span className="ux-price-tag">{item.price.amount} {item.price.currency}</span></div>
      </article>)}</div>
    </div>}
    <div className="ux-board-wrap" id="ux-menu-board">
      <header className="ux-menu-head"><p className="ux-kicker">{number} / {section.title}</p><h2 id="ux-menu-title">{title}</h2><div className="ux-menu-intro">{(content.menu?.intro || copy?.body) && <p>{content.menu?.intro || copy?.body}</p>}{categories.some((category) => category.items.length) && <p className="ux-menu-hint">Tap any item to see it up close.</p>}</div></header>
      {categories.length > 0 ? <div className="ux-board">
        {interactive && categories.length > 1 && <div className="ux-board-tabs" role="toolbar" aria-label={`Filter ${title} by category`}>
          <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
          {categories.map((category) => <button type="button" key={category.id} aria-pressed={filter === category.id} onClick={() => setFilter(category.id)}>{category.name}</button>)}
        </div>}
        {categories.map((category, index) => <section className="ux-board-group" id={`ux-cat-${domId(category.id)}`} key={category.id} hidden={filter !== "all" && filter !== category.id} aria-labelledby={`ux-cat-${domId(category.id)}-title`}>
          <div className="ux-board-cat"><span aria-hidden="true">{two(index + 1)}</span><h3 id={`ux-cat-${domId(category.id)}-title`}>{category.name}</h3>{category.description && <p>{category.description}</p>}{category.type && <em>{fromLabels[category.type]}</em>}</div>
          {category.items.length > 0 ? <ol>{category.items.map((item, itemIndex) => <li key={`${category.id}:${item.id}`}><button type="button" className="ux-row" aria-haspopup="dialog" aria-controls="ux-pop" onClick={openItem({ item, category, categoryNumber: two(index + 1) })}>
            <span className={`ux-thumb${itemIndex % 2 ? " ux-thumb--right" : ""}`}><MenuItemPhoto src={item.imageUrl ? resolve(item.imageUrl) : undefined} alt="" width={72} height={72} fallback={<TypeTile letter={initialOf(item.name)} />} /></span>
            <span className="ux-row-name">{item.name}</span>{item.description && <span className="ux-row-desc">{item.description}</span>}<span className="ux-row-price">{item.price.amount} {item.price.currency}</span>
          </button></li>)}</ol> : <p className="ux-empty">New selections coming soon.</p>}
        </section>)}
      </div> : <p className="ux-empty ux-empty--board">Our menu is being prepared. Please contact us for today’s selection.</p>}
    </div>
    {content.productCatalog.showFeaturedOnHome && featuredProducts.length > 0 && <div className="ux-products">
      <header className="ux-head"><p className="ux-kicker">Take a little home</p><h3>{content.productCatalog.title}</h3>{content.productCatalog.description && <p className="ux-intro">{content.productCatalog.description}</p>}</header>
      <div className="ux-product-row">{featuredProducts.map((product) => <a className="ux-product" href={`${base}/products/${product.slug}`} key={product.id}>
        <span className="ux-product-photo"><MenuItemPhoto src={product.images[0] ? resolve(product.images[0].imageUrl) : undefined} alt={product.images[0]?.alt ?? product.name} width={480} height={480} fallback={<TypeTile letter={initialOf(product.name)} label={product.name} />} /></span>
        <strong>{product.name}</strong>{product.shortDescription && <span>{product.shortDescription}</span>}<b className="ux-price-tag">{product.salePrice ?? product.price} {content.productCatalog.currency}</b>
      </a>)}</div>
    </div>}
    <dialog ref={poster.dialogRef} className="ux-pop" id="ux-pop" aria-labelledby="ux-pop-name" aria-describedby={current?.item.description ? "ux-pop-desc" : undefined}>
      <div className="ux-pop-in">
        <button type="button" className="ux-pop-close" autoFocus onClick={poster.close}><span>Close</span><i aria-hidden="true">✕</i></button>
        <figure className={`ux-pop-poster${current && !current.item.imageUrl ? " is-type" : ""}`}>
          {current && <MenuItemPhoto key={`${current.category.id}:${current.item.id}`} src={current.item.imageUrl ? resolve(current.item.imageUrl) : undefined} alt={current.item.imageAlt || current.item.name} width={1200} height={990} loading="eager" fallback={<TypeTile letter={initialOf(current.item.name)} label="No photo for this item" large />} />}
          <span className="ux-tape ux-tape--a" aria-hidden="true" /><span className="ux-tape ux-tape--b" aria-hidden="true" />
        </figure>
        <div className="ux-pop-copy">
          {current && <p className="ux-kicker">{current.categoryNumber} / {current.category.name}{current.category.type ? ` · ${fromLabels[current.category.type]}` : ""}</p>}
          <h3 id="ux-pop-name">{current?.item.name ?? ""}</h3>
          {current?.item.description && <p className="ux-pop-desc" id="ux-pop-desc">{current.item.description}</p>}
          {current && <p className="ux-pop-sticker"><span>{current.item.price.currency}</span>{current.item.price.amount}</p>}
        </div>
      </div>
    </dialog>
  </section>;
}

function Story({ content, context, section, number }: Below) {
  const about = content.about!;
  const copy = pageSectionCopy(content, "home", section.id);
  const details = about.details?.filter((detail) => detail.trim()) ?? [];
  const title = about.title || section.title;
  return <section className={`ux-about${about.imageUrl ? "" : " ux-about--no-image"}`} id={section.id} aria-labelledby="ux-about-title">
    <div className="ux-about-title"><p className="ux-kicker">{number} / {section.title}</p><h2 id="ux-about-title" style={{ "--ux-fit": longestWord(title) } as CSSProperties}>{title}</h2>
      {about.imageUrl && <span className="ux-about-photo"><MenuItemPhoto src={context.media.resolve(about.imageUrl)} alt={about.imageAlt || `${content.businessName} story`} width={800} height={600} fallback={<TypeTile letter={initialOf(content.businessName)} label={`${content.businessName} story image unavailable`} large />} /></span>}
    </div>
    <div className="ux-about-copy">
      <Body text={about.story} className="ux-about-lead" />
      {about.supportingDescription && <blockquote className="ux-about-quote">{about.supportingDescription}</blockquote>}
      <Body text={copy?.body} />
      {details.length > 0 && <ol className="ux-about-list">{details.map((detail, index) => <li key={`${index}-${detail}`}><span aria-hidden="true">{two(index + 1)}</span>{detail}</li>)}</ol>}
    </div>
  </section>;
}

function Gallery({ content, context, section, number }: Below) {
  const gallery = content.gallery!;
  const copy = pageSectionCopy(content, "home", section.id);
  return <section className="ux-gallery" id={section.id} aria-labelledby="ux-gallery-title">
    <header className="ux-head ux-head--row"><div><p className="ux-kicker">{number} / {section.title}</p><h2 id="ux-gallery-title">{gallery.title || section.title}</h2></div>{(gallery.intro || copy?.body) && <p className="ux-intro">{gallery.intro || copy?.body}</p>}</header>
    <div className="ux-strip" role="region" tabIndex={0} aria-label={`${gallery.title || section.title}, scroll sideways`}>{gallery.images.map((image, index) => <figure className={`ux-frame ux-frame--${(index % 3) + 1}`} key={image.id}>
      <span className="ux-frame-photo"><MenuItemPhoto src={context.media.resolve(image.imageUrl)} alt={image.alt} width={640} height={800} fallback={<TypeTile letter={initialOf(content.businessName)} label={image.alt} />} /></span>
      <figcaption><b aria-hidden="true">{two(index + 1)}</b>{image.caption || image.alt}</figcaption>
    </figure>)}</div>
  </section>;
}

function Faq({ content, section, number }: Below) {
  const copy = pageSectionCopy(content, "home", section.id);
  return <section className="ux-faq" id={section.id} aria-labelledby="ux-faq-title">
    <header className="ux-head"><p className="ux-kicker">{number} / {section.title}</p><h2 id="ux-faq-title">{content.faq!.title || section.title}</h2>{copy?.body && <p className="ux-intro">{copy.body}</p>}</header>
    <div className="ux-faq-list">{content.faq!.questions.map((item, index) => <details key={item.id}><summary><span aria-hidden="true">{two(index + 1)}</span>{item.question}<b aria-hidden="true">+</b></summary><Body text={item.answer} /></details>)}</div>
  </section>;
}

function Custom({ content, context, section, number }: Below) {
  const custom = content.customSections!.find((item) => item.id === section.id)!;
  return <section className={`ux-custom${custom.imageUrl ? " ux-custom--image" : ""}`} id={section.id} aria-labelledby={`${domId(section.id)}-title`}>
    <div className="ux-custom-copy"><p className="ux-kicker">{number} / {section.title}</p><h2 id={`${domId(section.id)}-title`}>{custom.title}</h2><Body text={custom.body} /></div>
    {custom.imageUrl && <span className="ux-custom-photo"><MenuItemPhoto src={context.media.resolve(custom.imageUrl)} alt={custom.imageAlt || custom.title} width={800} height={640} fallback={<TypeTile letter={initialOf(custom.title)} label={custom.imageAlt || custom.title} />} /></span>}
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
  return <section className={`ux-visit${hours.length ? "" : " ux-visit--no-hours"}`} id={section.id} aria-labelledby="ux-visit-title">
    {section.id !== "contacts" && <span id="contacts" className="ux-anchor" aria-hidden="true" />}
    <div className="ux-visit-lead">
      <p className="ux-kicker">{number} / {section.title}</p>
      <h2 id="ux-visit-title">{heading}</h2>
      {rest && <p className="ux-visit-address">{rest}</p>}
      <Body text={copy?.body || undefined} className="ux-visit-note" />
      {(contact?.phone || mapHref) && <div className="ux-visit-actions">
        {contact?.phone && <a className="ux-btn" href={telHref(contact.phone)}>Call {contact.phone}</a>}
        {mapHref && <a className="ux-btn ux-btn--ghost" href={mapHref} target="_blank" rel="noreferrer">Get directions <span aria-hidden="true">↗</span></a>}
      </div>}
      {(contact?.email || socials.links.length > 0 || socials.handles.length > 0) && <p className="ux-visit-meta">
        {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
        {socials.links.map((link) => <a key={`${link.label}-${link.url}`} href={link.url} target="_blank" rel="noreferrer">{link.label} <span aria-hidden="true">↗</span></a>)}
        {socials.handles.map((handle) => <span key={handle.label}>{handle.label} {handle.value}</span>)}
      </p>}
    </div>
    {hours.length > 0 && <div className="ux-timetable">
      <p className="ux-kicker">Opening hours</p>
      {status && <p className={`ux-status${status.isOpen ? " is-open" : ""}`} role="status"><span aria-hidden="true" />{cafeOpenStatusLabel(status)}</p>}
      <table><caption className="ux-sr">Opening hours</caption><tbody>{hours.map((entry) => <tr key={entry.day} className={status?.today === entry.day ? "is-today" : undefined}>
        <th scope="row">{capitalize(entry.day)}</th><td>{entry.closed || !entry.opensAt || !entry.closesAt ? "Closed" : `${entry.opensAt}–${entry.closesAt}`}</td><td>{status?.today === entry.day ? "Today" : ""}</td>
      </tr>)}</tbody></table>
    </div>}
    {map && <div className="ux-map"><PublicLocationMap location={map} label={contact?.mapAddress?.trim() || address || content.businessName} /></div>}
  </section>;
}

function UrbanBelowSection(props: Below) {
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
    ? <img className="ux-mono ux-mono--logo" src={context.media.resolve(content.logo.imageUrl)} alt="" width={36} height={36} />
    : <span className="ux-mono" aria-hidden="true">{initialOf(content.businessName)}</span>;
}

/** The condensed bar: server-rendered hidden and inert, shown once the poster (header and hero) leaves the screen. */
function StickyBar({ content, context, base }: { content: Content; context: PublicRendererContext; base: string }) {
  const barRef = useRef<HTMLDivElement>(null);
  const shown = useStickyAfterHero(barRef, ".urban-site", ".urban-poster");
  const sheet = useCafeDialog<true>();
  const links = urbanNavigation(content, base);
  // The bar's brand already links home, so its inline nav lists the sections only (the full-screen sheet keeps every link).
  const sectionLinks = links.filter((item) => {
    const href = new URL(item.href, "https://preview.invalid");
    return !(href.pathname.replace(/\/+$/u, "") === base && (!href.hash || href.hash === "#home"));
  });
  const address = addressText(content);
  const phone = content.contact?.phone;
  const ctaLabel = content.hero.primaryActionLabel || content.menu?.title;
  return <>
    <div ref={barRef} className={`ux-bar${shown ? " is-shown" : ""}`} inert={!shown} data-state={shown ? "shown" : "hidden"}>
      <a className="ux-bar-brand" href={base} aria-label={`${content.businessName} home`}><Monogram content={content} context={context} /><b>{content.businessName}</b></a>
      <nav className="ux-bar-nav" aria-label={`${content.businessName} sections`}>{sectionLinks.map((item) => <a key={item.id} href={item.href}>{item.label}</a>)}</nav>
      {ctaLabel && <a className="ux-bar-cta" href={actionHref(content.hero.primaryActionHref, "#menu")}>{ctaLabel}</a>}
      <button type="button" className="ux-bar-toggle" aria-haspopup="dialog" aria-controls="ux-sheet" onClick={(event) => sheet.open(true, event.currentTarget)}><span>Menu</span><i aria-hidden="true" /></button>
    </div>
    <dialog ref={sheet.dialogRef} className="ux-sheet" id="ux-sheet" aria-label={`${content.businessName} navigation`}>
      <button type="button" className="ux-pop-close" autoFocus onClick={sheet.close}><span>Close</span><i aria-hidden="true">✕</i></button>
      <nav aria-label={`${content.businessName} navigation`}>{links.map((item, index) => <a key={item.id} href={item.href} onClick={sheet.close}><small aria-hidden="true">{two(index + 1)}</small>{item.label}</a>)}</nav>
      {(address || phone) && <p>{address}{address && phone && <br />}{phone && <a href={telHref(phone)}>{phone}</a>}</p>}
    </dialog>
  </>;
}

function UrbanFooter({ content, base }: { content: Content; base: string }) {
  const contact = content.contact;
  const address = addressText(content);
  const socials = socialLinks(content);
  const mapHref = mapHrefOf(content);
  const links = urbanNavigation(content, base);
  const visit = Boolean(address || mapHref);
  const talk = Boolean(contact?.phone || contact?.email);
  const follow = socials.links.length > 0 || socials.handles.length > 0;
  return <footer className="ux-footer">
    <p className="ux-footer-word" aria-hidden="true">{content.businessName}</p>
    <div className="ux-footer-cols">
      <div><b>{content.businessName}</b>{content.description && <span>{content.description}</span>}</div>
      {visit && <div><b>Visit</b>{address && <span>{address}</span>}{mapHref && <a href={mapHref} target="_blank" rel="noreferrer">Get directions ↗</a>}</div>}
      {talk && <div><b>Talk to us</b>{contact?.phone && <a href={telHref(contact.phone)}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}</div>}
      {links.length > 0 && <nav aria-label={`${content.businessName} footer`}><b>Explore</b>{links.map((item) => <a key={item.id} href={item.href}>{item.label}</a>)}</nav>}
      {follow && <div className="ux-footer-social"><b>Follow</b>{socials.links.map((item) => <a key={`${item.label}-${item.url}`} href={item.url} target="_blank" rel="noreferrer">{item.label} ↗</a>)}{socials.handles.map((item) => <span key={item.label}>{item.label}: {item.value}</span>)}</div>}
    </div>
    <p className="ux-footer-bottom"><span>© {new Date().getFullYear()} {content.businessName}</span>{content.seo.title && content.seo.title !== content.businessName && <span>{content.seo.title}</span>}</p>
  </footer>;
}

function ProductPages({ content, context, base, path }: { content: Content; context: PublicRendererContext; base: string; path: string }) {
  const cleanPath = new URL(path, "https://preview.invalid").pathname.replace(/\/+$/u, "");
  const productsPath = `${base}/products`;
  const products = content.productCatalog.products.filter((product) => product.publicationStatus === "published");
  const slug = cleanPath.startsWith(`${productsPath}/`) ? cleanPath.slice(productsPath.length + 1) : "";
  const product = products.find((item) => item.slug === slug);
  const inquiry = product ? productInquiryHref(content, product.name) : undefined;
  if (cleanPath !== productsPath && !product) return null;
  return <main className="urban-site" data-template-renderer="cafe-urban" data-color-palette={isBuiltInCafeOriginalPalette(content, "urban") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "urban")}><BuiltInCafeHeader content={content} context={context} prefix="urban" base={base}/>
    {product ? <article className="urban-product-detail"><div>{product.images.map((image) => <ReferenceSafeImage key={image.id} src={context.media.resolve(image.imageUrl)} alt={image.alt}/>)}</div><section><p className="urban-eyebrow">{content.businessName} / {product.availability}</p><h1>{product.name}</h1><p>{product.description}</p><strong>{product.salePrice ?? product.price} {content.productCatalog.currency}</strong>{product.colors.length > 0 && <p>{product.colors.join(" · ")}</p>}{product.variants.map((variant) => <p key={variant.id}>{variant.name}: {variant.options.join(", ")}</p>)}{product.specifications.map((spec) => <p key={spec.name}>{spec.name}: {spec.value}</p>)}{inquiry && <a className="urban-button" href={inquiry}>Ask about {product.name} ↗</a>}</section></article>
      : <section className="urban-product-list"><p className="urban-eyebrow">{content.businessName}</p><h1>{content.productCatalog.title}</h1><p>{content.productCatalog.description}</p>{publishedProductGroups(content).map((group) => <section key={group.id}><h2>{group.name}</h2><div>{group.products.map((item) => <a className="urban-product-card" href={`${productsPath}/${item.slug}`} key={item.id}><ReferenceSafeImage src={context.media.resolve(item.images[0]!.imageUrl)} alt={item.images[0]!.alt}/><strong>{item.name}</strong><span>{item.shortDescription}</span><b>{item.salePrice ?? item.price} {content.productCatalog.currency}</b></a>)}</div></section>)}</section>}
    <BuiltInCafeFooter content={content} prefix="urban"/>
  </main>;
}

export function UrbanCafeRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="urban-site"><h1>Urban</h1><p>This café preview is unavailable.</p></main>;
  const content: BuiltInCafeContent = parsed.data;
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const productPage = ProductPages({ content, context, base, path: context.navigation.path });
  if (productPage) return productPage;
  const page = currentCafePage(content, context.navigation.path);
  if (page.id !== "home") return <BuiltInCafeCustomPage content={content} context={context} prefix="urban" base={base} page={page} style={builtInCafeStyle(content, "urban")}/>;
  const home = content.pages.find((item) => item.id === "home");
  const known = new Set(content.presentation.sections.map((section) => section.id));
  const extraSections = home?.sections.filter((section) => section.visible && section.body.trim() && !known.has(section.id)) ?? [];
  const visibleSections = visibleCafeSections(content);
  const theme = urbanTheme(content);
  const below = visibleSections.filter((section) => section.type !== "home" && urbanSectionRenders(content, section));
  const reviews = context.actions.publicReviews;
  // Reviews sit just before the visit section (or last when there is none), as in the approved prototype.
  const reviewsBefore = reviews ? below.find((section) => section.type === "contact")?.id : undefined;
  // Poster numbering continues from the hero (01): favourites, menu, story, gallery, reviews, visit…
  const numbers = new Map<string, string>();
  let counter = 1;
  for (const section of below) {
    if (section.id === reviewsBefore) numbers.set("#reviews", two(++counter));
    if (section.type === "menu" && featuredItemsOf(content).length) numbers.set("#featured", two(++counter));
    numbers.set(section.id, two(++counter));
  }
  if (reviews && !reviewsBefore) numbers.set("#reviews", two(++counter));
  const reviewsBlock = reviews ? <BuiltInCafeReveal><section className="ux-reviews" aria-label="Guest reviews"><div className="ux-reviews-inner"><p className="ux-kicker">{numbers.get("#reviews")} / Word on the street</p>{reviews}</div></section></BuiltInCafeReveal> : null;
  return <main className={`urban-site${theme.posterType ? " ux-poster-type" : ""}`} data-template-renderer="cafe-urban" data-color-palette={isBuiltInCafeOriginalPalette(content, "urban") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={{ ...builtInCafeStyle(content, "urban"), ...theme.style } as CSSProperties}>
    <div className="urban-poster">
      <BuiltInCafeHeader content={content} context={context} prefix="urban" base={base}/>
      {visibleSections.filter((section) => section.type === "home").map((section) => <UrbanSection key={section.id} content={content} context={context} section={section} base={base}/>)}
    </div>
    {below.map((section) => <Fragment key={section.id}>
      {section.id === reviewsBefore && reviewsBlock}
      <UrbanBelowSection content={content} context={context} section={section} base={base} number={numbers.get(section.id)!} featuredNumber={numbers.get("#featured")}/>
    </Fragment>)}
    {extraSections.map((section) => <BuiltInCafeReveal key={section.id}><section className="ux-custom" id={section.id} aria-labelledby={`${domId(section.id)}-title`}><div className="ux-custom-copy"><p className="ux-kicker">{content.businessName}</p><h2 id={`${domId(section.id)}-title`}>{section.title}</h2><Body text={section.body} /></div></section></BuiltInCafeReveal>)}
    {!reviewsBefore && reviewsBlock}
    <StickyBar content={content} context={context} base={base}/>
    <UrbanFooter content={content} base={base}/>
  </main>;
}
