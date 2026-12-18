import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { BuiltInCafeReveal } from "./BuiltInCafeChrome";
import { BcImage, ButterCrumbShell, butterCrumbSectionRenders, telHref } from "./ButterCrumbChrome";
import { actionHref, addressText, currentCafePage, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks } from "./builtInCafeContent";
import { cafeOpenStatusLabel, cafeWeekdays, useCafeOpenStatus } from "./cafeOpenNow";
import { PublicLocationMap } from "./PublicLocationMap";
import { formatPrice } from "./referenceModel";
import "./butterCrumbWindow.css";

type Content = CafeWebsiteContentV3;
type Section = Content["presentation"]["sections"][number];
type MenuItem = NonNullable<Content["menu"]>["categories"][number]["items"][number];
type Ctx = { content: Content; context: PublicRendererContext; base: string; resolve: (source: string) => string };

const two = (value: number) => String(value).padStart(2, "0");
const capitalize = (value: string) => `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
const paragraphs = (value: string) => value.split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean);
const price = (item: { price: { amount: number; currency: string } }) => formatPrice(item.price.amount, item.price.currency);
const productPrice = (value: string, currency: string) => `${value} ${currency}`;
const letterOf = (value: string) => value.trim().slice(0, 1).toUpperCase() || "B";
const arrow = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** True after the first client render. Toggle states (aria-pressed) are only announced once the buttons can act on them. */
function useHydrated() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

/** The part after the last comma or full stop is set in italic; with neither, the last two words. Derived from hero.title, no new field. */
function Headline({ title }: { title: string }) {
  const trimmed = title.trim();
  const cut = Math.max(trimmed.lastIndexOf(","), trimmed.slice(0, -1).lastIndexOf("."));
  if (cut > 0 && cut < trimmed.length - 1) return <>{trimmed.slice(0, cut + 1)} <em>{trimmed.slice(cut + 1).trim()}</em></>;
  const words = trimmed.split(/\s+/u);
  if (words.length < 3) return <>{trimmed}</>;
  return <>{words.slice(0, -2).join(" ")} <em>{words.slice(-2).join(" ")}</em></>;
}

function Note({ content, section }: { content: Content; section: Section }) {
  const body = pageSectionCopy(content, "home", section.id)?.body?.trim();
  return body ? <p className="bcw-note">{body}</p> : null;
}

function Hero({ content, resolve, section, base }: Ctx & { section: Section }) {
  const menuShown = content.presentation.sections.some((entry) => entry.type === "menu" && butterCrumbSectionRenders(content, entry));
  const primaryHref = actionHref(content.hero.primaryActionHref, menuShown ? "#menu" : `${base}/menu`);
  const secondaryHref = actionHref(content.hero.secondaryActionHref, "#contact");
  const note = content.hero.supportingNote?.trim();
  return <section className="bcw-hero" id={section.id} aria-labelledby="bcw-hero-title">
    <div className="bcw-hero-copy">
      <p className="bcw-kicker">{section.title && section.title !== content.businessName ? `${section.title} · ${content.businessName}` : content.businessName}</p>
      <h1 id="bcw-hero-title"><Headline title={content.hero.title} /></h1>
      <p className="bcw-hero-lede">{content.hero.description}</p>
      <Note content={content} section={section} />
      <div className="bcw-actions">
        <a className="bcw-btn bcw-btn--primary bcw-btn--lg" href={primaryHref}>{content.hero.primaryActionLabel?.trim() || "Explore the bakery"} {arrow}</a>
        {content.hero.secondaryActionLabel?.trim() && <a className="bcw-btn bcw-btn--ghost bcw-btn--lg" href={secondaryHref}>{content.hero.secondaryActionLabel}</a>}
      </div>
      {note && <p className="bcw-hero-note">{note}</p>}
    </div>
    <div className="bcw-window">
      <figure className="bcw-window-glass">
        <BcImage src={content.hero.imageUrl ? resolve(content.hero.imageUrl) : "/assets/templates/butter-crumb/hero-bakery.webp"} alt={content.hero.imageAlt ?? "Warm bakery café interior"} loading="eager" style={{ objectPosition: content.hero.imagePosition ?? "center 55%" }} letter={letterOf(content.businessName)} />
        <span className="bcw-panes" aria-hidden="true" />
        <span className="bcw-gilt" aria-hidden="true">{content.businessName}</span>
      </figure>
      {content.hero.secondaryImageUrl
        ? <figure className="bcw-plate"><BcImage src={resolve(content.hero.secondaryImageUrl)} alt={content.hero.secondaryImageAlt ?? ""} letter={letterOf(content.businessName)} /></figure>
        : <span className="bcw-plate bcw-plate--mark" aria-hidden="true"><b>{letterOf(content.businessName)}</b></span>}
      {note && <svg className="bcw-ring" viewBox="0 0 200 200" aria-hidden="true"><defs><path id="bcw-ring-path" d="M100,100 m-80,0 a80,80 0 1,1 160,0 a80,80 0 1,1 -160,0" /></defs><text><textPath href="#bcw-ring-path" textLength="500">{`${note} · `}</textPath></text></svg>}
    </div>
  </section>;
}

/** Today at a glance: status (after load), address and phone, shown under the hero when the contact section is on. */
function Ribbon({ content }: { content: Content }) {
  const status = useCafeOpenStatus(content.contact?.openingHours);
  const address = addressText(content);
  const phone = content.contact?.phone;
  if (!status && !address && !phone) return null;
  return <div className="bcw-ribbon" role="note" aria-label="Today at a glance">
    {status && <span><span className={`bcw-dot${status.isOpen ? " is-open" : ""}`} aria-hidden="true" />{cafeOpenStatusLabel(status)}</span>}
    {address && <span>{address}</span>}
    {phone && <a href={telHref(phone)}>{phone}</a>}
  </div>;
}

function Showcase({ content, resolve }: Ctx) {
  if (!content.featuredMenu.enabled || !content.menu) return null;
  const featured = content.menu.categories.flatMap((category) => category.items.filter((item) => item.featured).map((item) => ({ item, category }))).slice(0, 3);
  if (!featured.length) return null;
  return <section className={`bcw-showcase bcw-showcase--${featured.length}`} id="featured-menu" aria-labelledby="bcw-featured-title">
    <header className="bcw-head bcw-head--center">
      <p className="bcw-kicker">{content.businessName}</p>
      <h2 id="bcw-featured-title">{content.featuredMenu.title || "Signature Treats"}</h2>
      {content.featuredMenu.intro && <p>{content.featuredMenu.intro}</p>}
    </header>
    <div className="bcw-case">{featured.map(({ item, category }, index) => <article className="bcw-case-item" key={`${category.id}-${item.id}`}>
      <div className="bcw-case-photo"><BcImage src={item.imageUrl ? resolve(item.imageUrl) : undefined} alt={item.imageAlt ?? ""} letter={letterOf(item.name)} /><span className="bcw-tag"><small>No. {two(index + 1)}</small>{price(item)}</span></div>
      <p className="bcw-case-cat">{category.name}</p>
      <h3>{item.name}</h3>
      {item.description && <p className="bcw-case-desc">{item.description}</p>}
    </article>)}</div>
  </section>;
}

/** The counter: tabs filter the list after load (all categories show without JavaScript); pointing at an item shows it in the display case. */
function Counter({ content, resolve, section }: Ctx & { section: Section }) {
  const menu = content.menu!;
  const categories = menu.categories.filter((category) => category.items.length > 0);
  const items = categories.flatMap((category) => category.items.map((item) => ({ item, category, key: `${category.id}/${item.id}` })));
  const firstPhoto = items.find((entry) => entry.item.imageUrl) ?? items[0]!;
  const hydrated = useHydrated();
  const [filter, setFilter] = useState("all");
  const [active, setActive] = useState(firstPhoto.key);
  const current = items.find((entry) => entry.key === active) ?? firstPhoto;
  const choose = (next: string) => {
    setFilter(next);
    const inTab = items.filter((entry) => next === "all" || entry.category.id === next);
    const pick = inTab.find((entry) => entry.item.imageUrl) ?? inTab[0];
    if (pick) setActive(pick.key);
  };
  const preview = (entry: { item: MenuItem; category: (typeof categories)[number] }) => <>
    {entry.item.imageUrl ? <BcImage src={resolve(entry.item.imageUrl)} alt="" letter={letterOf(entry.item.name)} /> : <span className="bcw-preview-type"><b>{letterOf(entry.item.name)}</b></span>}
    <div className="bcw-preview-cap"><p>{entry.category.name}</p><h3>{entry.item.name}</h3>{entry.item.description && <p className="bcw-preview-desc">{entry.item.description}</p>}<span>{price(entry.item)}</span></div>
  </>;
  return <section className="bcw-counter" id={section.id} aria-labelledby="bcw-menu-title">
    <header className="bcw-head bcw-head--split">
      <div><p className="bcw-kicker">{section.title}</p><h2 id="bcw-menu-title">{menu.title || section.title}</h2></div>
      <div>{menu.intro && <p>{menu.intro}</p>}<Note content={content} section={section} /></div>
    </header>
    <div className="bcw-counter-grid">
      <aside className="bcw-preview" aria-hidden="true"><div className="bcw-preview-card">{preview(current)}</div></aside>
      <div className="bcw-counter-list">
        {categories.length > 1 && <div className="bcw-tabs" role="group" aria-label="Menu categories">
          <button type="button" className={filter === "all" ? "is-on" : undefined} aria-pressed={hydrated ? filter === "all" : undefined} onClick={() => choose("all")}>All <span>{items.length}</span></button>
          {categories.map((category) => <button type="button" key={category.id} className={filter === category.id ? "is-on" : undefined} aria-pressed={hydrated ? filter === category.id : undefined} onClick={() => choose(category.id)}>{category.name} <span>{category.items.length}</span></button>)}
        </div>}
        {categories.map((category) => <div className="bcw-cat" key={category.id} hidden={filter !== "all" && filter !== category.id}>
          <div className="bcw-cat-head"><h3>{category.name}</h3>{category.description && <p>{category.description}</p>}</div>
          <ul>{category.items.map((item) => {
            const key = `${category.id}/${item.id}`;
            return <li key={item.id}><button type="button" className={`bcw-row${key === current.key ? " is-active" : ""}`} onMouseEnter={() => setActive(key)} onFocus={() => setActive(key)} onClick={() => setActive(key)}>
              {item.imageUrl ? <BcImage src={resolve(item.imageUrl)} alt="" letter={letterOf(item.name)} /> : <span className="bcw-row-ph" aria-hidden="true">{letterOf(item.name)}</span>}
              <span className="bcw-row-text"><strong>{item.name}</strong>{item.description && <span>{item.description}</span>}</span>
              <span className="bcw-row-price">{price(item)}</span>
            </button></li>;
          })}</ul>
        </div>)}
      </div>
    </div>
  </section>;
}

/** Featured products from the catalog, as on the live page: shown with the menu when the owner turns them on. */
function TakeHome({ content, base, resolve }: Ctx) {
  const products = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
  if (!content.productCatalog.showFeaturedOnHome || !products.length) return null;
  return <section className="bcw-takehome" aria-labelledby="bcw-takehome-title">
    <header className="bcw-head bcw-head--split"><div><p className="bcw-kicker">A few things to take home</p><h2 id="bcw-takehome-title">{content.productCatalog.title}</h2></div><div>{content.productCatalog.description && <p>{content.productCatalog.description}</p>}<a className="bcw-btn bcw-btn--ghost" href={`${base}/products`}>See all products</a></div></header>
    <div className="bcw-product-grid">{products.map((product) => <a className="bcw-product-card" href={`${base}/products/${product.slug}`} key={product.id}><BcImage src={resolve(product.images[0]!.imageUrl)} alt={product.images[0]!.alt} letter={letterOf(product.name)} /><strong>{product.name}</strong>{product.shortDescription && <span>{product.shortDescription}</span>}<b>{productPrice(product.salePrice ?? product.price, content.productCatalog.currency)}</b></a>)}</div>
  </section>;
}

function Story({ content, resolve, section }: Ctx & { section: Section }) {
  const about = content.about!;
  const details = (about.details ?? []).filter((detail) => detail.trim());
  return <section className="bcw-story" id={section.id} aria-labelledby="bcw-story-title">
    <figure className="bcw-story-photo"><BcImage src={about.imageUrl ? resolve(about.imageUrl) : "/assets/templates/butter-crumb/bakery-preparation.webp"} alt={about.imageAlt ?? "Bakery ingredients prepared for baking"} letter={letterOf(content.businessName)} /></figure>
    <div className="bcw-story-card">
      <p className="bcw-kicker">{section.title}</p>
      <h2 id="bcw-story-title">{about.title || section.title}</h2>
      {about.supportingDescription?.trim() && <blockquote>{about.supportingDescription}</blockquote>}
      {paragraphs(about.story).map((part, index) => <p key={index}>{part}</p>)}
      <Note content={content} section={section} />
      {details.length > 0 && <ol className="bcw-details">{details.map((detail, index) => <li key={`${index}-${detail}`}><span aria-hidden="true">{two(index + 1)}</span>{detail}</li>)}</ol>}
    </div>
  </section>;
}

/** Gallery viewer: thumbnails, previous/next buttons and arrow keys. Without JavaScript every photo is still visible as a thumbnail. */
function Gallery({ content, resolve, section }: Ctx & { section: Section }) {
  const gallery = content.gallery!;
  const shots = gallery.images;
  const hydrated = useHydrated();
  const [index, setIndex] = useState(0);
  const go = (next: number) => setIndex((next + shots.length) % shots.length);
  const shot = shots[Math.min(index, shots.length - 1)]!;
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowRight") { event.preventDefault(); go(index + 1); }
    if (event.key === "ArrowLeft") { event.preventDefault(); go(index - 1); }
  };
  const caption = (entry: (typeof shots)[number]) => entry.caption?.trim() || entry.alt;
  return <section className="bcw-gallery" id={section.id} aria-labelledby="bcw-gallery-title">
    <header className="bcw-head bcw-head--split">
      <div><p className="bcw-kicker">{section.title}</p><h2 id="bcw-gallery-title">{gallery.title || section.title}</h2></div>
      <div>{gallery.intro && <p>{gallery.intro}</p>}<Note content={content} section={section} /></div>
    </header>
    <div className="bcw-viewer" onKeyDown={shots.length > 1 ? onKeyDown : undefined}>
      <figure className="bcw-stage">
        <BcImage key={shot.id} src={resolve(shot.imageUrl)} alt={shot.alt} letter={letterOf(content.businessName)} />
        <figcaption aria-live="polite"><span>{caption(shot)}</span>{shots.length > 1 && <span className="bcw-count"><b>{two(index + 1)}</b> / {two(shots.length)}</span>}</figcaption>
        {shots.length > 1 && <>
          <button type="button" className="bcw-step bcw-step--prev" aria-label="Previous photo" onClick={() => go(index - 1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5 7 10l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
          <button type="button" className="bcw-step bcw-step--next" aria-label="Next photo" onClick={() => go(index + 1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
        </>}
      </figure>
      {shots.length > 1 && <div className="bcw-thumbs" role="group" aria-label="Choose a photo" style={{ "--bcw-thumbs": Math.min(shots.length, 6) } as CSSProperties}>
        {shots.map((entry, position) => <button type="button" key={entry.id} className={position === index ? "is-on" : undefined} aria-pressed={hydrated ? position === index : undefined} aria-label={`Photo ${position + 1}: ${caption(entry)}`} onClick={() => go(position)}><BcImage src={resolve(entry.imageUrl)} alt="" letter={letterOf(content.businessName)} /></button>)}
      </div>}
    </div>
  </section>;
}

function Faq({ content, section }: Ctx & { section: Section }) {
  const faq = content.faq!;
  return <section className="bcw-faq" id={section.id} aria-labelledby="bcw-faq-title">
    <header className="bcw-head"><p className="bcw-kicker">{section.title}</p><h2 id="bcw-faq-title">{faq.title || section.title}</h2><Note content={content} section={section} /></header>
    <div className="bcw-faq-list">{faq.questions.map((question, index) => <details key={question.id} open={index === 0}><summary>{question.question}<i aria-hidden="true" /></summary><p>{question.answer}</p></details>)}</div>
  </section>;
}

function Custom({ content, resolve, section }: Ctx & { section: Section }) {
  const custom = content.customSections?.find((entry) => entry.id === section.id);
  if (!custom) return null;
  return <section className={`bcw-custom${custom.imageUrl ? " bcw-custom--image" : ""}`} id={section.id} aria-labelledby={`${section.id}-title`}>
    <div className="bcw-custom-copy">
      <p className="bcw-kicker">{section.title !== custom.title ? section.title : content.businessName}</p>
      <h2 id={`${section.id}-title`}>{custom.title}</h2>
      {paragraphs(custom.body).map((part, index) => <p key={index}>{part}</p>)}
    </div>
    {custom.imageUrl && <figure className="bcw-custom-photo"><BcImage src={resolve(custom.imageUrl)} alt={custom.imageAlt ?? custom.title} letter={letterOf(custom.title)} /></figure>}
  </section>;
}

function Visit({ content, section }: Ctx & { section: Section }) {
  const contact = content.contact!;
  const status = useCafeOpenStatus(contact.openingHours);
  const address = addressText(content);
  const socials = socialLinks(content);
  const hours = cafeWeekdays.flatMap((day) => contact.openingHours?.find((entry) => entry.day === day) ?? []);
  const mapHref = contact.mapEnabled ? (contact.mapUrl ?? (contact.mapCoordinates ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}` : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined)) : undefined;
  const parts = address ? address.split(", ") : [];
  const heading = contact.mapAddress?.trim() || parts[0] || content.businessName;
  const rest = contact.mapAddress?.trim() ? address : parts.slice(1).join(", ");
  const details = [
    ...(contact.email ? [{ label: "Email", node: <a href={`mailto:${contact.email}`}>{contact.email}</a> }] : []),
    ...socials.handles.map((handle) => ({ label: handle.label, node: <>{handle.value}</> })),
  ];
  return <section className="bcw-visit" id={section.id} aria-labelledby="bcw-visit-title">
    <span id="contacts" className="bcw-anchor" aria-hidden="true" />
    <div className="bcw-visit-in">
      <div className="bcw-visit-copy">
        <p className="bcw-kicker">{section.title}</p>
        <h2 id="bcw-visit-title">{heading}</h2>
        {rest && <p className="bcw-visit-addr">{rest}</p>}
        <Note content={content} section={section} />
        {(mapHref || contact.phone) && <div className="bcw-actions">
          {mapHref && <a className="bcw-btn bcw-btn--light bcw-btn--lg" href={mapHref} target="_blank" rel="noreferrer">Get directions {arrow}</a>}
          {contact.phone && <a className="bcw-btn bcw-btn--outline-light bcw-btn--lg" href={telHref(contact.phone)}>Call {contact.phone}</a>}
        </div>}
        {details.length > 0 && <dl className="bcw-contacts">{details.map((detail) => <div key={detail.label}><dt>{detail.label}</dt><dd>{detail.node}</dd></div>)}</dl>}
        {socials.links.length > 0 && <p className="bcw-social">{socials.links.map((link) => <a key={`${link.label}-${link.url}`} href={link.url} target="_blank" rel="noreferrer">{link.label} <span aria-hidden="true">↗</span></a>)}</p>}
      </div>
      {hours.length > 0 && <div className="bcw-sign">
        <div className="bcw-sign-card">
          {status && <p className={`bcw-sign-status${status.isOpen ? " is-open" : ""}`} role="status"><span className={`bcw-dot${status.isOpen ? " is-open" : ""}`} aria-hidden="true" />{cafeOpenStatusLabel(status)}</p>}
          <h3>Opening hours</h3>
          <ul>{hours.map((entry) => <li key={entry.day} className={status?.today === entry.day ? "is-today" : undefined}><span>{capitalize(entry.day)}{status?.today === entry.day && <em> today</em>}</span><span>{entry.closed || !entry.opensAt || !entry.closesAt ? "Closed" : `${entry.opensAt}–${entry.closesAt}`}</span></li>)}</ul>
        </div>
      </div>}
    </div>
    {contact.mapEnabled && contact.mapCoordinates && <div className="bcw-visit-in bcw-map"><PublicLocationMap location={contact.mapCoordinates} label={contact.mapAddress?.trim() || address || content.businessName} /></div>}
  </section>;
}

function HomePage(props: Ctx) {
  const { content, context } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const sections = content.presentation.sections.filter((section) => butterCrumbSectionRenders(content, section));
  const contactShown = sections.some((section) => section.type === "contact");
  const home = content.pages.find((entry) => entry.id === "home");
  const knownIds = new Set(content.presentation.sections.map((section) => section.id));
  const extras = home?.sections.filter((section) => section.visible && section.body.trim() && !knownIds.has(section.id)) ?? [];

  useEffect(() => {
    // Editor previews intercept link clicks, so scroll to the requested section ourselves.
    const hash = new URL(context.navigation.path, "https://preview.invalid").hash.slice(1);
    const documentRef = rootRef.current?.ownerDocument;
    if (!hash || !documentRef) return;
    const target = documentRef.getElementById(decodeURIComponent(hash) === "contacts" ? "contact" : decodeURIComponent(hash));
    const view = documentRef.defaultView;
    if (!target || !view) return;
    const reduce = view.matchMedia?.("(prefers-reduced-motion: reduce)").matches || content.settings?.disableAnimations;
    target.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [context.navigation.path, content.settings?.disableAnimations]);

  const render = (section: Section): ReactNode => {
    if (section.type === "home") return <><Hero {...props} section={section} />{contactShown && <Ribbon content={content} />}</>;
    if (section.type === "menu") return <><BuiltInCafeReveal><Showcase {...props} /></BuiltInCafeReveal><BuiltInCafeReveal><Counter {...props} section={section} /></BuiltInCafeReveal><BuiltInCafeReveal><TakeHome {...props} /></BuiltInCafeReveal></>;
    const body = section.type === "about" ? <Story {...props} section={section} />
      : section.type === "gallery" ? <Gallery {...props} section={section} />
        : section.type === "faq" ? <Faq {...props} section={section} />
          : section.type === "custom" ? <Custom {...props} section={section} />
            : section.type === "contact" ? <Visit {...props} section={section} /> : null;
    return <BuiltInCafeReveal>{body}</BuiltInCafeReveal>;
  };

  return <div ref={rootRef} className="bcw-home">
    {sections.map((section) => <div className="bcw-slot" key={section.id}>{render(section)}</div>)}
    {extras.map((section) => <section className="bcw-custom" id={section.id} key={section.id} aria-labelledby={`${section.id}-title`}><div className="bcw-custom-copy"><p className="bcw-kicker">{content.businessName}</p><h2 id={`${section.id}-title`}>{section.title}</h2>{paragraphs(section.body).map((part, index) => <p key={index}>{part}</p>)}</div></section>)}
  </div>;
}

function CustomPage({ content, page }: Ctx & { page: Content["pages"][number] }) {
  return <article className="bcw-page">
    <header className="bcw-head"><p className="bcw-kicker">{content.businessName}</p><h1>{page.title}</h1></header>
    {page.sections.filter((section) => section.visible && section.body.trim()).map((section, index) => <section key={section.id} id={section.id}><span aria-hidden="true">{two(index + 1)}</span><div><h2>{section.title}</h2>{paragraphs(section.body).map((part, position) => <p key={position}>{part}</p>)}</div></section>)}
  </article>;
}

function ProductList({ content, base, resolve }: Ctx) {
  const currency = content.productCatalog.currency;
  return <section className="bcw-products" aria-labelledby="bcw-products-title">
    <header className="bcw-head"><p className="bcw-kicker">{content.businessName}</p><h1 id="bcw-products-title">{content.productCatalog.title}</h1>{content.productCatalog.description && <p>{content.productCatalog.description}</p>}</header>
    {publishedProductGroups(content).map((group) => <section className="bcw-product-group" id={group.id} key={group.id} aria-labelledby={`${group.id}-title`}><h2 id={`${group.id}-title`}>{group.name}</h2><div className="bcw-product-grid">{group.products.map((product) => <a className="bcw-product-card" href={`${base}/products/${product.slug}`} key={product.id}><BcImage src={resolve(product.images[0]!.imageUrl)} alt={product.images[0]!.alt} letter={letterOf(product.name)} /><strong>{product.name}</strong>{product.shortDescription && <span>{product.shortDescription}</span>}<b>{productPrice(product.salePrice ?? product.price, currency)}</b></a>)}</div></section>)}
  </section>;
}

function ProductDetail({ content, base, resolve, product }: Ctx & { product: Content["productCatalog"]["products"][number] }) {
  const category = content.productCatalog.categories.find((entry) => entry.id === product.categoryId);
  const inquiry = productInquiryHref(content, product.name);
  const currency = content.productCatalog.currency;
  return <article className="bcw-product">
    <div className="bcw-product-images">{product.images.map((image) => <BcImage key={image.id} src={resolve(image.imageUrl)} alt={image.alt} letter={letterOf(product.name)} />)}</div>
    <div className="bcw-product-copy">
      <a className="bcw-kicker" href={`${base}/products#${category?.slug ?? "other-products"}`}>{category?.name ?? content.productCatalog.title}</a>
      <h1>{product.name}</h1>
      <p className="bcw-product-price">{product.salePrice != null && product.salePrice !== product.price ? <><b>{productPrice(product.salePrice, currency)}</b> <s>{productPrice(product.price, currency)}</s></> : <b>{productPrice(product.price, currency)}</b>}</p>
      {product.description && <p>{product.description}</p>}
      <p className="bcw-product-meta">{product.availability === "preorder" ? "Available to pre-order" : product.availability === "unavailable" ? "Currently unavailable" : "Available"}</p>
      {product.colors.length > 0 && <p className="bcw-product-meta">{product.colors.join(", ")}</p>}
      {product.variants.map((variant) => <p className="bcw-product-meta" key={variant.id}>{variant.name}: {variant.options.join(", ")}</p>)}
      {product.specifications.map((specification) => <p className="bcw-product-meta" key={specification.name}>{specification.name}: {specification.value}</p>)}
      <div className="bcw-actions">{inquiry && <a className="bcw-btn bcw-btn--primary bcw-btn--lg" href={inquiry} rel="noreferrer" target="_blank">Ask about this product on WhatsApp</a>}<a className="bcw-btn bcw-btn--ghost bcw-btn--lg" href={base}>Back to the bakery</a></div>
    </div>
  </article>;
}

/** Butter & Crumb, "The pâtisserie window": the home page, custom pages and the product catalog. */
export function ButterCrumbRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="bcw-site bcw-unavailable" data-template-renderer="butter-crumb"><h1>Butter & Crumb</h1><p>This template preview is unavailable.</p></main>;
  const content = parsed.data;
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const resolve = (source: string) => context.media.resolve(source);
  const props: Ctx = { content, context, base, resolve };
  const pathname = new URL(context.navigation.path, "https://preview.invalid").pathname;
  const productListPath = pathname === `${base}/products` || pathname === `${base}/products/`;
  const productSlug = pathname.startsWith(`${base}/products/`) && !productListPath ? pathname.slice(`${base}/products/`.length) : undefined;
  const product = content.productCatalog.products.find((entry) => entry.slug === productSlug && entry.publicationStatus === "published");
  const menuShown = content.presentation.sections.some((section) => section.type === "menu" && butterCrumbSectionRenders(content, section));
  const ctaLabel = content.hero.primaryActionLabel?.trim();
  const primary = ctaLabel && menuShown ? { label: ctaLabel, href: `${base}#menu` } : undefined;

  let page: ReactNode;
  if (productListPath && content.productCatalog.products.some((entry) => entry.publicationStatus === "published")) page = <ProductList {...props} />;
  else if (product) page = <ProductDetail {...props} product={product} />;
  else {
    const current = currentCafePage(content, context.navigation.path);
    page = current.id !== "home" ? <CustomPage {...props} page={current} /> : <HomePage {...props} />;
  }
  return <ButterCrumbShell content={content} context={context} base={base} primary={primary}>{page}</ButterCrumbShell>;
}
