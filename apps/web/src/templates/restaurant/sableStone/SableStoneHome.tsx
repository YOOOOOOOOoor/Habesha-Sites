import { useId, useRef, type ReactNode } from "react";
import { usePublicRatingSummaryState } from "@/features/customer/PublicRatingSummaries";
import { MenuItemRating, menuItemPath } from "../restaurantShared";
import { isStudioSectionHidden, pickFeatured } from "../../studioSettings";
import { SiteLink, allMenuEntries, formatMenuPrice, type MenuEntry, type SableStoneKit } from "./sableStoneKit";

/** Decorative round stamp: the text runs around a circle with a ✳ at its centre. */
function Stamp({ label }: { label: string }) {
  const pathId = useId().replace(/:/gu, "");
  const ring = `${label.toUpperCase()} ✳ `.repeat(label.length > 28 ? 1 : 2);
  return <span className="ss-stamp" aria-hidden="true">
    <svg viewBox="0 0 160 160" focusable="false">
      <defs><path id={pathId} d="M80 80m-58 0a58 58 0 1 1 116 0a58 58 0 1 1-116 0" /></defs>
      <circle cx="80" cy="80" r="76" className="ss-stamp-disc" />
      <circle cx="80" cy="80" r="44" className="ss-stamp-ring" />
      <text><textPath href={`#${pathId}`} textLength="364" lengthAdjust="spacingAndGlyphs">{ring}</textPath></text>
    </svg>
    <span className="ss-stamp-centre">✳</span>
  </span>;
}

function HandArrow() {
  return <svg className="ss-hand-arrow" viewBox="0 0 120 70" aria-hidden="true" focusable="false"><path d="M112 8C86 6 52 14 34 38c-6 8-9 15-11 22" /><path d="M12 46l11 16 13-13" /></svg>;
}

function DishPlate({ kit, entry, className = "" }: { kit: SableStoneKit; entry: MenuEntry; className?: string }) {
  return entry.item.image?.url
    ? <span className={`ss-plate ${className}`}>{kit.image(entry.item.image.url, { alt: entry.item.image.alt ?? "" })}</span>
    : <span className={`ss-plate ss-plate--type ss-patterned ${className}`} aria-hidden="true"><span>✳</span></span>;
}

export function DishCard({ kit, entry, headingLevel = 3 }: { kit: SableStoneKit; entry: MenuEntry; headingLevel?: 3 | 4 }) {
  const { category, item } = entry;
  const Heading = headingLevel === 3 ? "h3" : "h4";
  return <SiteLink kit={kit} to={menuItemPath(category.id, item.id)} className="ss-dish-card">
    <DishPlate kit={kit} entry={entry} className="ss-dish-plate" />
    <span className="ss-eyebrow">{category.name}</span>
    <Heading className="ss-dish-name">{item.name}</Heading>
    {item.description && <p className="ss-dish-description">{item.description}</p>}
    <span className="ss-dish-meta"><b className="ss-price">{formatMenuPrice(item.price, kit.text("menu.priceFallback", "Market"))}</b><MenuItemRating categoryId={category.id} itemId={item.id} compact /></span>
  </SiteLink>;
}

function SectionHead({ kicker, title, action, id }: { kicker?: string; title: string; action?: ReactNode; id: string }) {
  return <div className="ss-section-head">
    <div>{kicker && <p className="ss-hand">{kicker}</p>}<h2 id={id}>{title}</h2></div>
    {action}
  </div>;
}

function Hero({ kit }: { kit: SableStoneKit }) {
  const { hero, identity } = kit.content;
  const eyebrow = kit.copy?.heroEyebrow ?? identity.tagline;
  const primary = hero?.primaryAction ?? { label: "Discover the menu", href: "/menu" };
  const stampLabel = kit.text("home.hero.stamp", identity.tagline ?? identity.name);
  const hasImage = Boolean(hero?.image?.url);
  return <section className={`ss-hero ss-patterned${hasImage ? " ss-hero--with-plate" : ""}`} aria-labelledby="ss-hero-name">
    <div className="ss-wrap ss-hero-grid">
      <h1 className="ss-hero-name" id="ss-hero-name">{identity.name}</h1>
      {hasImage && <div className="ss-hero-art">
        <p className="ss-hero-note" aria-hidden="true"><span>{kit.text("home.hero.note", "take your time")}</span><HandArrow /></p>
        <span className="ss-hero-plate">{kit.image(hero?.image?.url, { alt: hero?.image?.alt, priority: true })}</span>
        <Stamp label={stampLabel} />
      </div>}
      <div className="ss-hero-copy">
        {eyebrow && <p className="ss-eyebrow">{eyebrow}</p>}
        {hero?.title && <h2 className="ss-hero-title">{hero.title}</h2>}
        {hero?.text && <p className="ss-hero-text">{hero.text}</p>}
        <div className="ss-actions">
          <SiteLink kit={kit} to={primary.href} className="ss-pill ss-pill--cream">{primary.label} <span aria-hidden="true">→</span></SiteLink>
          <SiteLink kit={kit} to="/contact" className="ss-pill ss-pill--outline">{kit.text("home.hero.secondary", "Find us")}</SiteLink>
        </div>
      </div>
    </div>
  </section>;
}

function InfoStrip({ kit, besidePlate }: { kit: SableStoneKit; besidePlate: boolean }) {
  const contact = kit.content.contact;
  const hours = contact?.hours ?? [];
  if (!hours.length && !contact?.address && !contact?.phone) return null;
  return <section className={`ss-info${besidePlate ? " ss-info--beside-plate" : ""}`} aria-label={kit.text("home.info.label", "Opening hours and contact")}>
    <div className="ss-wrap"><dl className="ss-info-list">
      {hours.length > 0 && <div><dt className="ss-eyebrow">{kit.text("home.info.hours", "Hours")}</dt><dd>{hours.map((entry) => <span key={entry.label}><b>{entry.label}</b> {entry.value}</span>)}</dd></div>}
      {contact?.address && <div><dt className="ss-eyebrow">{kit.text("home.info.address", "Find us")}</dt><dd>{contact.address}</dd></div>}
      {contact?.phone && <div><dt className="ss-eyebrow">{kit.text("home.info.phone", "Call")}</dt><dd><a href={`tel:${contact.phone.replace(/\s+/gu, "")}`}>{contact.phone}</a></dd></div>}
    </dl></div>
  </section>;
}

function Introduction({ kit }: { kit: SableStoneKit }) {
  const intro = kit.content.introduction;
  if (!intro?.title && !intro?.body) return null;
  const used = new Set([intro.image?.url, kit.content.hero?.image?.url].filter(Boolean));
  const extras = (kit.content.gallery ?? []).filter((entry) => entry.url && !used.has(entry.url)).slice(0, 2);
  const action = intro.action ?? { label: "Our story", href: "/about" };
  return <section className="ss-intro" aria-labelledby="ss-intro-title">
    <div className="ss-wrap ss-intro-grid">
      {intro.image?.url && <div className={`ss-trio ss-trio--${extras.length}`}>
        <span className="ss-trio-main">{kit.image(intro.image.url, { alt: intro.image.alt })}</span>
        {extras.map((entry, index) => <span key={`${entry.url}-${index}`} className={`ss-trio-extra ss-trio-extra--${index}`}>{kit.image(entry.url, { alt: entry.alt })}</span>)}
      </div>}
      <div className="ss-intro-copy">
        <p className="ss-hand">{kit.copy?.introductionEyebrow ?? "A thoughtful kind of welcome"}</p>
        {intro.title && <h2 id="ss-intro-title">{intro.title}</h2>}
        {intro.body && <p className="ss-lede">{intro.body}</p>}
        <SiteLink kit={kit} to={action.href} className="ss-link">{action.label} <span aria-hidden="true">→</span></SiteLink>
      </div>
    </div>
  </section>;
}

function Featured({ kit }: { kit: SableStoneKit }) {
  const entries = pickFeatured(kit.content, allMenuEntries(kit), (entry) => `${entry.category.id}/${entry.item.id}`, (items) => items).slice(0, 4);
  const rowRef = useRef<HTMLDivElement>(null);
  const scroll = (direction: 1 | -1) => {
    const row = rowRef.current;
    if (!row) return;
    const card = row.querySelector<HTMLElement>(".ss-dish-card");
    const reduced = row.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: direction * ((card?.offsetWidth ?? row.clientWidth * 0.8) + 16), behavior: reduced ? "auto" : "smooth" });
  };
  const fullMenu = <SiteLink kit={kit} to="/menu" className="ss-link">{kit.text("home.featured.link", "View the full menu")} <span aria-hidden="true">→</span></SiteLink>;
  return <section className="ss-featured" aria-labelledby="ss-featured-title">
    <div className="ss-wrap">
      <SectionHead id="ss-featured-title" kicker={kit.text("home.featured.kicker", "A few favorites")} title={kit.copy?.menuHeading ?? "From the kitchen"} action={fullMenu} />
      {entries.length ? <>
        <div ref={rowRef} className={`ss-dish-row ss-dish-row--${entries.length}`}>{entries.map((entry) => <DishCard key={`${entry.category.id}/${entry.item.id}`} kit={kit} entry={entry} />)}</div>
        {entries.length > 1 && <div className="ss-row-controls">
          <button type="button" onClick={() => scroll(-1)} aria-label={kit.text("home.featured.previous", "Previous dishes")}><span aria-hidden="true">←</span></button>
          <button type="button" onClick={() => scroll(1)} aria-label={kit.text("home.featured.next", "More dishes")}><span aria-hidden="true">→</span></button>
        </div>}
      </> : <p className="ss-empty">{kit.text("home.featured.empty", kit.text("menu.empty", "Our current menu will be here soon."))}</p>}
    </div>
  </section>;
}

function Story({ kit }: { kit: SableStoneKit }) {
  const member = kit.content.modules.team?.members[0];
  const intro = kit.content.introduction;
  const dish = allMenuEntries(kit).find((entry) => entry.item.image?.url);
  const portrait = member?.image?.url ? member.image : intro?.image ?? kit.content.gallery?.[0];
  const body = member?.biography ?? intro?.body;
  if (!portrait?.url && !body) return null;
  const hasTeam = Boolean(member);
  return <section className="ss-story" aria-labelledby="ss-story-title">
    <div className="ss-wrap ss-story-grid">
      {portrait?.url && <div className="ss-story-media">
        <span className="ss-story-frame">{kit.image(portrait.url, { alt: portrait.alt })}</span>
        {dish?.item.image?.url && dish.item.image.url !== portrait.url && <span className="ss-story-dish">{kit.image(dish.item.image.url, { alt: dish.item.image.alt })}</span>}
      </div>}
      <div className="ss-story-copy">
        <p className="ss-hand">{kit.text("home.chef.kicker", "Care, craft, and curiosity")}</p>
        <h2 id="ss-story-title">{kit.text("home.chef.title", "A kitchen guided by the season.")}</h2>
        {member && <p className="ss-story-person"><b>{member.name}</b>{member.role ? ` · ${member.role}` : ""}</p>}
        {body && <p className="ss-lede">{body}</p>}
        <SiteLink kit={kit} to={hasTeam ? "/team" : intro?.action?.href ?? "/about"} className="ss-pill ss-pill--on-accent">{hasTeam ? kit.text("home.chef.link", "Meet our people") : intro?.action?.label ?? "Our story"} <span aria-hidden="true">→</span></SiteLink>
      </div>
    </div>
  </section>;
}

function GalleryCollage({ kit }: { kit: SableStoneKit }) {
  const images = (kit.content.gallery ?? []).filter((entry) => entry.url).slice(0, 5);
  if (!images.length) return null;
  const captions = kit.text("gallery.captions", "At the table|From the pass|A place to gather|In season").split("|");
  const link = <SiteLink kit={kit} to="/gallery" className="ss-link">{kit.text("home.gallery.link", "Step inside")} <span aria-hidden="true">→</span></SiteLink>;
  return <section className="ss-gallery" aria-labelledby="ss-gallery-title">
    <div className="ss-wrap">
      <SectionHead id="ss-gallery-title" kicker={kit.text("home.gallery.kicker", "The room in a few frames")} title={kit.text("home.gallery.title", "Made for being here.")} action={link} />
      <div className={`ss-collage ss-collage--${images.length}`}>
        {images.map((entry, index) => <figure key={`${entry.url}-${index}`} className="ss-collage-item">
          {kit.image(entry.url, { alt: entry.alt })}
          <figcaption>{entry.caption ?? captions[index % Math.max(captions.length, 1)]}</figcaption>
        </figure>)}
      </div>
    </div>
  </section>;
}

function ReviewsBand({ kit }: { kit: SableStoneKit }) {
  const testimonials = kit.content.modules.testimonials?.items ?? [];
  const { menuItems } = usePublicRatingSummaryState();
  const favourites = allMenuEntries(kit)
    .map((entry) => ({ entry, summary: menuItems.get(`${entry.category.id}/${entry.item.id}`) }))
    .filter((candidate): candidate is { entry: MenuEntry; summary: { averageRating: number; total: number } } => Boolean(candidate.summary && candidate.summary.total > 0))
    .sort((a, b) => b.summary.averageRating - a.summary.averageRating || b.summary.total - a.summary.total)
    .slice(0, 3);
  const cta = <div className="ss-reviews-cta">
    <p>{kit.text("home.reviews.cta", "Tried something? Leave a review on its dish page.")}</p>
    <SiteLink kit={kit} to="/menu" className="ss-pill ss-pill--cream">{kit.text("home.reviews.ctaLink", "Browse the menu")} <span aria-hidden="true">→</span></SiteLink>
  </div>;
  if (!testimonials.length && !favourites.length) return <section className="ss-reviews ss-reviews--slim ss-patterned" aria-label={kit.text("home.reviews.kicker", "From the dining room")}><div className="ss-wrap">{cta}</div></section>;
  return <section className="ss-reviews ss-patterned" aria-labelledby="ss-reviews-title">
    <div className="ss-wrap">
      <div className="ss-section-head">
        <div><p className="ss-hand">{kit.text("home.reviews.kicker", "From the dining room")}</p><h2 id="ss-reviews-title">{testimonials.length ? kit.text("testimonials.title", "Kind words from our guests") : kit.text("home.reviews.favourites", "Guests’ favourites")}</h2></div>
      </div>
      {testimonials.length > 0 && <div className="ss-quote-row">
        {testimonials.map((item) => <figure key={item.id} className="ss-quote">
          <span className="ss-quote-mark" aria-hidden="true">“</span>
          <blockquote><p>{item.quote}</p></blockquote>
          <figcaption><b>{item.author}</b>{item.attribution ? <span>{item.attribution}</span> : null}</figcaption>
        </figure>)}
      </div>}
      {favourites.length > 0 && <div className="ss-favourites">
        {testimonials.length > 0 && <h3>{kit.text("home.reviews.favourites", "Guests’ favourites")}</h3>}
        <ol>{favourites.map(({ entry, summary }) => <li key={`${entry.category.id}/${entry.item.id}`}>
          <SiteLink kit={kit} to={menuItemPath(entry.category.id, entry.item.id)} aria-label={`${entry.item.name}, ${summary.averageRating.toFixed(1)} out of 5 stars from ${summary.total} ${summary.total === 1 ? "review" : "reviews"}`}>
            <span className="ss-favourite-name">{entry.item.name}</span>
            <span className="ss-favourite-score" aria-hidden="true">★ {summary.averageRating.toFixed(1)} · {summary.total} {summary.total === 1 ? "review" : "reviews"}</span>
          </SiteLink>
        </li>)}</ol>
      </div>}
      {cta}
    </div>
  </section>;
}

function Faq({ kit }: { kit: SableStoneKit }) {
  const faq = kit.content.faq ?? [];
  if (!faq.length) return null;
  return <section className="ss-faq" aria-labelledby="ss-faq-title">
    <div className="ss-wrap ss-faq-grid">
      <div><p className="ss-hand">{kit.text("faq.kicker", "FAQ")}</p><h2 id="ss-faq-title">{kit.text("faq.title", "A few questions")}</h2></div>
      <div className="ss-faq-list">{faq.map((item, index) => <details key={index}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</div>
    </div>
  </section>;
}

export function ContactLines({ kit }: { kit: SableStoneKit }) {
  const contact = kit.content.contact;
  if (!contact) return null;
  return <address>
    {contact.address && <span className="ss-visit-address">{contact.address}</span>}
    {contact.phone && <a href={`tel:${contact.phone.replace(/\s+/gu, "")}`}>{contact.phone}</a>}
    {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
  </address>;
}

export function MapsLink({ kit }: { kit: SableStoneKit }) {
  const address = kit.content.contact?.address;
  return address ? <a className="ss-pill ss-pill--outline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer">{kit.text("home.visit.maps", "Open in maps")} <span aria-hidden="true">↗</span></a> : null;
}

export function HoursCard({ kit, level = 3 }: { kit: SableStoneKit; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  const hours = kit.content.contact?.hours ?? [];
  if (!hours.length) return null;
  return <div className="ss-hours-card">
    <div className="ss-gingham" aria-hidden="true" />
    <Heading>{kit.text("home.info.hours", "Hours")}</Heading>
    <dl>{hours.map((entry) => <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>)}</dl>
  </div>;
}

function Visit({ kit }: { kit: SableStoneKit }) {
  const contact = kit.content.contact;
  const hours = contact?.hours ?? [];
  if (!contact || (!hours.length && !contact.address && !contact.phone && !contact.email)) return null;
  return <section className="ss-visit" aria-labelledby="ss-visit-title">
    <div className="ss-wrap ss-visit-grid">
      <div className="ss-visit-copy">
        <p className="ss-hand">{kit.text("home.visit.kicker", "Come and see us")}</p>
        <h2 id="ss-visit-title">{kit.text("home.visit.title", "Pull up a chair.")}</h2>
        <ContactLines kit={kit} />
        <div className="ss-actions">
          <SiteLink kit={kit} to="/contact" className="ss-pill ss-pill--primary">{kit.text("home.visit.link", "All the details")} <span aria-hidden="true">→</span></SiteLink>
          <MapsLink kit={kit} />
        </div>
      </div>
      <HoursCard kit={kit} />
    </div>
  </section>;
}

export function SableStoneHome({ kit }: { kit: SableStoneKit }) {
  /** Sections the owner switched off in the editor; their content is kept. */
  const shown = (key: string) => !isStudioSectionHidden(kit.content, key);
  return <main className="ss-home" id="main-content">
    <Hero kit={kit} />
    {shown("info") && <InfoStrip kit={kit} besidePlate={Boolean(kit.content.hero?.image?.url)} />}
    {shown("intro") && <Introduction kit={kit} />}
    {shown("featured") && <Featured kit={kit} />}
    {shown("story") && <Story kit={kit} />}
    {shown("gallery") && <GalleryCollage kit={kit} />}
    {shown("reviews") && <ReviewsBand kit={kit} />}
    <Faq kit={kit} />
    {shown("visit") && <Visit kit={kit} />}
  </main>;
}
