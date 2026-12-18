import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createMenuItemRouteKey } from "@habesha/contracts";
import { BuiltInCafeReveal } from "./BuiltInCafeChrome";
import { cafeOpenStatusLabel, useCafeOpenStatus } from "./cafeOpenNow";
import { PublicLocationMap } from "./PublicLocationMap";
import { formatPrice } from "./referenceModel";
import { SignatureImage, SignatureLayout, signatureMediaResolver, signatureModel, type SignatureContent, type SignatureNavLink, type SignatureSection } from "./SignatureCafeChrome";

type Content = SignatureContent;
type Section = SignatureSection;
type MenuItem = NonNullable<Content["menu"]>["categories"][number]["items"][number];
type NavLink = SignatureNavLink;

const roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];
const numeral = (index: number) => `${roman[index] ?? String(index + 1)}.`;
const capitalize = (value: string) => `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
const paragraphs = (value: string) => value.split(/\n\s*\n/u).map((part) => part.trim()).filter(Boolean);

/**
 * Signature home page, "The morning edition": the café as a printed broadsheet.
 * Renders every home section type itself (hero, featured, menu, about, gallery, contact,
 * FAQ and custom sections) from the shared café content. The full menu and item pages are
 * SignatureCafeMenu and SignatureCafeMenuItem; header and footer come from SignatureCafeChrome.
 */
export function SignatureCafeHome({ content, navigation, mediaBasePath, routePath, previewWindow, brandStyle }: {
  content: Content;
  navigation: NavLink[];
  mediaBasePath?: string;
  routePath: string;
  previewWindow?: Window;
  brandStyle?: CSSProperties;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hoursStatus = useCafeOpenStatus(content.contact?.openingHours);
  const model = signatureModel(content, navigation);
  const { base, sections, categories, featured, about, contact, address, addressParts, hours, handles, hasMap, directions, customFor, bodySections, showFeatured, domId, primaryHref, secondaryHref, primaryLabel, secondaryLabel } = model;
  const resolve = signatureMediaResolver(mediaBasePath);
  const initial = content.businessName.trim().slice(0, 1).toUpperCase() || "S";
  const sectionTitle = (type: Section["type"], fallback: string) => sections.find((section) => section.type === type)?.title || fallback;
  const homeTitle = sectionTitle("home", "");
  const kickerLabel = homeTitle && homeTitle.toLowerCase() !== "home" ? homeTitle : address?.locality?.trim();

  useEffect(() => {
    // Editor previews intercept link clicks, so scroll to the requested section ourselves.
    const hash = new URL(routePath, "https://signature.invalid").hash.slice(1);
    const root = rootRef.current;
    if (!hash || !root) return;
    const id = hash === "contact" ? "contacts" : hash === "featured" ? "featured-menu" : decodeURIComponent(hash);
    const target = root.ownerDocument.getElementById(id);
    const view = root.ownerDocument.defaultView;
    if (!target || !view) return;
    const reduce = view.matchMedia?.("(prefers-reduced-motion: reduce)").matches || content.settings?.disableAnimations;
    target.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [routePath, content.settings?.disableAnimations]);

  const price = (item: MenuItem) => formatPrice(item.price.amount, item.price.currency);
  const itemHref = (categoryId: string, itemId: string) => `${base}/menu/${createMenuItemRouteKey(categoryId, itemId)}`;
  const head = (index: number, id: string, title: string, intro?: string) => <header className="sg-rule-head"><p className="sg-section-no" aria-hidden="true">{numeral(index)}</p><h2 id={id}>{title}</h2>{intro?.trim() ? <p>{intro}</p> : null}</header>;
  const hoursText = (entry: (typeof hours)[number]) => entry.closed || !entry.opensAt || !entry.closesAt ? "Closed" : `${entry.opensAt}–${entry.closesAt}`;

  let sectionIndex = 0;
  const renderSection = (section: Section): ReactNode => {
    const index = sectionIndex++;
    const id = domId(section);
    if (section.type === "menu" && content.menu) return <section className="sg-menu" id={id} aria-labelledby="sg-menu-title">
      {head(index, "sg-menu-title", content.menu.title || section.title, content.menu.intro)}
      <div className="sg-menu-layout">
        <nav className="sg-menu-index" aria-label="Menu sections"><p>In this menu</p>{categories.map((category, position) => <a key={category.id} href={`${base}#sg-cat-${category.id}`}><span aria-hidden="true">{String.fromCharCode(65 + (position % 26))}</span>{category.name}</a>)}<a className="sg-menu-full" href={`${base}/menu`}>Search the full menu<span aria-hidden="true">→</span></a></nav>
        <div className="sg-menu-cols">{categories.map((category, position) => <section className="sg-menu-cat" id={`sg-cat-${category.id}`} key={category.id} aria-labelledby={`sg-cat-${category.id}-title`}>
          <p className="sg-no">{String.fromCharCode(65 + (position % 26))}{category.type ? ` · ${category.type === "drinks" ? "Drinks" : "Food"}` : ""}</p>
          <h3 id={`sg-cat-${category.id}-title`}>{category.name}</h3>
          {category.description?.trim() && <p className="sg-cat-desc">{category.description}</p>}
          <ul>{category.items.map((item) => <li key={item.id}><p className="sg-leader"><a href={itemHref(category.id, item.id)}>{item.name}</a><i aria-hidden="true" /><b>{price(item)}</b></p>{item.description?.trim() && <p className="sg-item-desc">{item.description}</p>}</li>)}</ul>
        </section>)}</div>
      </div>
    </section>;
    if (section.type === "about" && about) {
      const details = (about.details ?? []).filter((detail) => detail.trim());
      const modifiers = [about.supportingDescription?.trim() ? "" : " sg-about--no-pull", about.imageUrl ? "" : " sg-about--no-fig", details.length ? "" : " sg-about--no-notes"].join("");
      return <section className="sg-about" id={id} aria-labelledby="sg-about-title">
        {head(index, "sg-about-title", about.title || section.title)}
        <div className={`sg-about-grid${modifiers}`}>
          {about.supportingDescription?.trim() && <blockquote className="sg-pull">“{about.supportingDescription}”</blockquote>}
          {about.story.trim() && <div className="sg-about-text">{paragraphs(about.story).map((part, position) => <p key={position} className={position === 0 ? "sg-dropcap" : undefined}>{part}</p>)}</div>}
          {about.imageUrl && <figure className="sg-about-fig"><SignatureImage className="sg-about-img" src={resolve(about.imageUrl)} alt={about.imageAlt ?? ""} fallbackLetter={initial} />{about.imageAlt && <figcaption><b>Fig. 2</b> {about.imageAlt}</figcaption>}</figure>}
          {details.length > 0 && <aside className="sg-notes" aria-label="Notes from the counter"><p className="sg-no">Notes from the counter</p><ol>{details.map((detail, position) => <li key={position}>{detail}</li>)}</ol></aside>}
        </div>
      </section>;
    }
    if (section.type === "gallery" && content.gallery) return <section className="sg-gallery" id={id} aria-labelledby="sg-gallery-title">
      {head(index, "sg-gallery-title", content.gallery.title || section.title, content.gallery.intro)}
      <div className="sg-plates" data-count={Math.min(content.gallery.images.length, 6)}>{content.gallery.images.map((image, position) => <figure className={`sg-plate sg-plate--${(position % 6) + 1}`} key={image.id}><div><SignatureImage src={resolve(image.imageUrl)} alt={image.alt} fallbackLetter={initial} /></div><figcaption><b>Fig. {position + 3}</b> {image.caption?.trim() || image.alt}</figcaption></figure>)}</div>
    </section>;
    if (section.type === "faq" && content.faq) return <section className="sg-faq" id={id} aria-labelledby="sg-faq-title">
      {head(index, "sg-faq-title", content.faq.title || section.title)}
      <dl className="sg-faq-list">{content.faq.questions.map((question) => <div key={question.id}><dt>{question.question}</dt><dd>{question.answer}</dd></div>)}</dl>
    </section>;
    if (section.type === "custom") {
      const custom = customFor(section.id);
      if (!custom) return null;
      return <section className={`sg-custom${custom.imageUrl ? " sg-custom--image" : ""}`} id={id} aria-labelledby={`${id}-title`}>
        {head(index, `${id}-title`, custom.title || section.title)}
        <div className="sg-custom-body">
          {custom.body.trim() && <div className="sg-custom-text">{paragraphs(custom.body).map((part, position) => <p key={position}>{part}</p>)}</div>}
          {custom.imageUrl && <figure className="sg-custom-fig"><SignatureImage src={resolve(custom.imageUrl)} alt={custom.imageAlt ?? ""} fallbackLetter={initial} />{custom.imageAlt && <figcaption>{custom.imageAlt}</figcaption>}</figure>}
        </div>
      </section>;
    }
    if (section.type === "contact" && contact) return <section className="sg-visit" id={id} aria-labelledby="sg-visit-title">
      <span id="contact" className="sg-anchor" aria-hidden="true" />
      {head(index, "sg-visit-title", section.title)}
      <div className="sg-visit-grid">
        {(addressParts.length > 0 || directions) && <div className="sg-visit-col"><p className="sg-no">Address</p>{addressParts.length > 0 && <p className="sg-visit-big">{addressParts[0]}{addressParts.length > 1 && <><br />{addressParts.slice(1).join(", ")}</>}</p>}{directions && <a className="sg-btn" href={directions} target="_blank" rel="noreferrer">Get directions<span aria-hidden="true">↗</span></a>}</div>}
        {hours.length > 0 && <div className="sg-visit-col"><p className="sg-no">Opening hours</p>{hoursStatus && <p className={`sg-status${hoursStatus.isOpen ? " is-open" : ""}`} role="status">{cafeOpenStatusLabel(hoursStatus)}</p>}<table className="sg-hours"><caption className="sg-sr-only">Opening hours</caption><tbody>{hours.map((entry) => <tr key={entry.day} className={hoursStatus?.today === entry.day ? "is-today" : undefined}><th scope="row">{capitalize(entry.day)}{hoursStatus?.today === entry.day && <span className="sg-today"> · today</span>}</th><td>{hoursText(entry)}</td></tr>)}</tbody></table></div>}
        {(contact.phone || contact.email || handles.length > 0 || (contact.socialLinks?.length ?? 0) > 0) && <div className="sg-visit-col"><p className="sg-no">Contact</p>
          {contact.phone && <p className="sg-leader"><span>Phone</span><i aria-hidden="true" /><a href={`tel:${contact.phone.replace(/[^+\d]/gu, "")}`}>{contact.phone}</a></p>}
          {contact.email && <p className="sg-leader"><span>Email</span><i aria-hidden="true" /><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}
          {handles.map(([label, value]) => <p className="sg-handle" key={label}>{label}: {value}</p>)}
          {contact.socialLinks?.map((link) => <a className="sg-social" key={`${link.label}-${link.url}`} href={link.url} target="_blank" rel="noreferrer">{link.label}<span aria-hidden="true"> ↗</span></a>)}
        </div>}
      </div>
      {hasMap && contact.mapCoordinates && <div className="sg-map"><PublicLocationMap location={contact.mapCoordinates} label={contact.mapAddress?.trim() || addressParts.join(", ") || content.businessName} previewWindow={previewWindow} /></div>}
    </section>;
    return null;
  };

  const heroIndex = bodySections.filter((section) => section.type === "menu" || section.type === "about" || section.type === "gallery" || section.type === "contact").slice(0, 4);

  return <SignatureLayout content={content} model={model} mediaBasePath={mediaBasePath} previewWindow={previewWindow} brandStyle={brandStyle} current="home" rootRef={rootRef}>
      <section className="sg-hero" id="home" aria-labelledby="sg-hero-title">
        <div className="sg-hero-copy">
          {(kickerLabel || content.hero.supportingNote?.trim()) && <p className="sg-kicker">{kickerLabel && <span>{kickerLabel}</span>}{content.hero.supportingNote?.trim()}</p>}
          <h1 id="sg-hero-title">{content.hero.title}</h1>
          <div className="sg-hero-cols">
            <p className="sg-hero-lede">{content.hero.description}</p>
            {(primaryLabel || secondaryLabel) && <div className="sg-hero-actions">{primaryLabel && <a className="sg-btn" href={primaryHref}>{primaryLabel}<span aria-hidden="true">→</span></a>}{secondaryLabel && <a className="sg-link" href={secondaryHref}>{secondaryLabel}</a>}</div>}
          </div>
        </div>
        <figure className={`sg-hero-figure${content.hero.secondaryImageUrl ? " sg-hero-figure--inset" : ""}`}>
          <div className="sg-hero-img"><SignatureImage src={content.hero.imageUrl ? resolve(content.hero.imageUrl) : undefined} alt={content.hero.imageAlt ?? ""} loading="eager" style={{ objectPosition: content.hero.imagePosition ?? "center" }} fallbackLetter={initial} /></div>
          {content.hero.secondaryImageUrl && <SignatureImage className="sg-hero-inset" src={resolve(content.hero.secondaryImageUrl)} alt={content.hero.secondaryImageAlt ?? ""} fallbackLetter={initial} />}
          {content.hero.imageUrl && content.hero.imageAlt && <figcaption><b>Fig. 1</b> {content.hero.imageAlt}</figcaption>}
        </figure>
        {heroIndex.length > 0 && <nav className="sg-hero-index" aria-label="On this page">{heroIndex.map((section, position) => <a key={section.id} href={`${base}#${domId(section)}`}><span aria-hidden="true">0{position + 1}</span>{section.navLabel || section.title}</a>)}</nav>}
      </section>

      {showFeatured && <BuiltInCafeReveal><section className="sg-featured" id="featured-menu" aria-labelledby="sg-featured-title">
        {head(sectionIndex++, "sg-featured-title", content.featuredMenu.title, content.featuredMenu.intro)}
        <div className="sg-columns">{featured.map(({ item, category }, position) => <article className="sg-col-item" key={`${category.id}-${item.id}`}>
          <p className="sg-no">No. {position + 1} · {category.name}</p>
          <div className="sg-col-img"><SignatureImage src={item.imageUrl ? resolve(item.imageUrl) : undefined} alt={item.imageAlt ?? ""} fallbackLetter={item.name.slice(0, 1).toUpperCase()} /></div>
          <h3><a href={itemHref(category.id, item.id)}>{item.name}</a></h3>
          {item.description?.trim() && <p className="sg-col-desc">{item.description}</p>}
          <p className="sg-leader"><span>Price</span><i aria-hidden="true" /><b>{price(item)}</b></p>
        </article>)}</div>
      </section></BuiltInCafeReveal>}

      {bodySections.map((section) => <BuiltInCafeReveal key={section.id}>{renderSection(section)}</BuiltInCafeReveal>)}
  </SignatureLayout>;
}
