import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { ReferenceSafeImage } from "./ReferenceSafeImage";
import { actionHref, addressText, builtInCafeStyle, cafeNavigation, currentCafePage, isBuiltInCafeOriginalPalette, openingHoursText, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks, visibleCafeSections } from "./builtInCafeContent";
import "./builtInCafeTemplates.css";

function SundayPage({ content, context, page }: { content: CafeWebsiteContentV3; context: PublicRendererContext; page: CafeWebsiteContentV3["pages"][number] }) {
  return <main className="ss-site" data-template-renderer="sunday-social" data-color-palette={isBuiltInCafeOriginalPalette(content, "ss") ? "original" : "custom"} style={builtInCafeStyle(content, "ss")}>
    <header className="ss-header"><a className="ss-wordmark" href={`/site/${encodeURIComponent(content.slug)}`}>
      {content.logo?.imageUrl ? <ReferenceSafeImage className="ss-logo" alt={content.logo.imageAlt ?? ""} src={context.media.resolve(content.logo.imageUrl)}/> : null}
      <span>{content.businessName}<small>{content.description}</small></span>
    </a><nav aria-label="Sunday Social navigation">{cafeNavigation(content).map((item) => <a href={item.href} key={item.id}>{item.label}</a>)}</nav></header>
    <article className="ss-page-copy"><p className="ss-kicker">{content.businessName}</p><h1>{page.title}</h1>{page.sections.filter((section) => section.visible).map((section) => <section key={section.id}><h2>{section.title}</h2><p>{section.body}</p></section>)}</article>
    <footer className="ss-footer"><strong>{content.businessName}</strong><span>{content.description}</span></footer>
  </main>;
}

function HomeSection({ content, context, section }: { content: CafeWebsiteContentV3; context: PublicRendererContext; section: CafeWebsiteContentV3["presentation"]["sections"][number] }) {
  const copy = pageSectionCopy(content, "home", section.id);
  const note = copy?.body ? <p className="ss-section-note">{copy.body}</p> : null;
  if (section.type === "home") return <section className="ss-hero" id={section.id} key={section.id}>
    <div className="ss-hero-copy"><p className="ss-kicker">{section.title}</p><h1>{content.hero.title}</h1><p className="ss-hero-description">{content.hero.description}</p>{note}<div className="ss-actions"><a className="ss-button" href={actionHref(content.hero.primaryActionHref, "#menu")}>{content.hero.primaryActionLabel ?? "See the menu"} <span aria-hidden="true">↗</span></a>{content.hero.secondaryActionLabel && <a className="ss-button ss-button--secondary" href={actionHref(content.hero.secondaryActionHref, "#contact")}>{content.hero.secondaryActionLabel} <span aria-hidden="true">↗</span></a>}<span>{content.hero.supportingNote}</span></div></div>
    <div className="ss-hero-photo"><ReferenceSafeImage alt={content.hero.imageAlt ?? "Welcoming neighborhood café"} src={content.hero.imageUrl ? context.media.resolve(content.hero.imageUrl) : undefined} style={{ objectPosition: content.hero.imagePosition ?? "center" }}/><span>{content.hero.secondaryImageUrl ? <ReferenceSafeImage alt={content.hero.secondaryImageAlt ?? ""} src={context.media.resolve(content.hero.secondaryImageUrl)}/> : content.featuredMenu.intro}</span></div>
    <span className="ss-hero-index">01 / YOUR NEIGHBORHOOD TABLE</span>
  </section>;
  if (section.type === "about") return <section className="ss-atmosphere" id={section.id} key={section.id}><div className="ss-atmosphere-image"><ReferenceSafeImage alt={content.about?.imageAlt ?? "Coffee prepared with care"} src={content.about?.imageUrl ? context.media.resolve(content.about.imageUrl) : undefined}/></div><div><p className="ss-kicker">{section.title}</p><h2>{content.about?.title}</h2><p>{content.about?.story}</p><p>{content.about?.supportingDescription}</p>{note}{content.about?.details?.length ? <ul>{content.about.details.map((detail, index) => <li key={`${detail}-${index}`}>{detail}</li>)}</ul> : null}<span className="ss-intro-sign">Made for the everyday.</span></div></section>;
  if (section.type === "menu") return <section className="ss-menu-list" id={section.id} key={section.id}><div className="ss-section-heading"><div><p className="ss-kicker">{section.title}</p><h2>{content.menu?.title}</h2>{content.menu?.intro && <p>{content.menu.intro}</p>}</div><p>{content.featuredMenu.intro}</p></div>{note}
    {content.featuredMenu.enabled && <div className="ss-favorite-grid">{content.menu?.categories.flatMap((category) => category.items).filter((item) => item.featured).slice(0, 3).map((item, index) => <article className="ss-favorite-card" key={item.id}><span className="ss-card-number">0{index + 1}</span>{item.imageUrl && <ReferenceSafeImage alt={item.imageAlt ?? item.name} src={context.media.resolve(item.imageUrl)}/>}<h3>{item.name}</h3><p>{item.description}</p><b>{item.price.amount} {item.price.currency}</b></article>)}</div>}
    <div className="ss-menu-columns">{content.menu?.categories.map((category) => <article key={category.id}><h3>{category.name}</h3><p>{category.description}</p>{category.items.map((item) => <div className="ss-menu-row" key={item.id}>{item.imageUrl && <ReferenceSafeImage alt={item.imageAlt ?? item.name} src={context.media.resolve(item.imageUrl)}/>}<span>{item.name}<small>{item.description}</small></span><b>{item.price.amount} {item.price.currency}</b></div>)}</article>)}</div>
    {content.productCatalog.showFeaturedOnHome && <div className="ss-product-grid" aria-label={content.productCatalog.title}><h3>{content.productCatalog.title}</h3><p>{content.productCatalog.description}</p>{content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount).map((product) => <a className="ss-product-card" href={`/site/${encodeURIComponent(content.slug)}/products/${product.slug}`} key={product.id}><ReferenceSafeImage alt={product.images[0]?.alt ?? product.name} src={context.media.resolve(product.images[0]!.imageUrl)}/><strong>{product.name}</strong><span>{product.shortDescription}</span><b>{product.salePrice ?? product.price} {content.productCatalog.currency}</b></a>)}</div>}
  </section>;
  if (section.type === "gallery") return content.gallery?.images.length ? <section className="ss-gallery" id={section.id} key={section.id}><div className="ss-gallery-heading"><p className="ss-kicker">{section.title}</p><h2>{content.gallery.title}</h2><p>{content.gallery.intro}</p>{note}</div><div className="ss-gallery-grid">{content.gallery.images.map((entry) => <figure key={entry.id}><ReferenceSafeImage alt={entry.alt} src={context.media.resolve(entry.imageUrl)}/><figcaption>{entry.caption}</figcaption></figure>)}</div></section> : null;
  if (section.type === "faq") return content.faq?.questions.length ? <section className="ss-faq" id={section.id} key={section.id}><p className="ss-kicker">{section.title}</p><h2>{content.faq.title}</h2>{note}{content.faq.questions.map((item) => <details key={item.id}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section> : null;
  if (section.type === "custom") {
    const custom = content.customSections?.find((entry) => entry.id === section.id);
    return custom ? <section className="ss-custom-section" id={section.id} key={section.id}><p className="ss-kicker">{section.title}</p><h2>{custom.title}</h2><p>{custom.body}</p>{custom.imageUrl && <ReferenceSafeImage alt={custom.imageAlt ?? custom.title} src={context.media.resolve(custom.imageUrl)}/>}</section> : null;
  }
  if (section.type === "contact") {
    const contact = content.contact;
    const socials = socialLinks(content);
    const hours = openingHoursText(content);
    const address = addressText(content);
    const mapHref = contact?.mapEnabled ? (contact.mapUrl ?? (contact.mapCoordinates ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}` : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined)) : undefined;
    return <section className="ss-contact" id={section.id} key={section.id}><p className="ss-kicker">{section.title}</p><h2>{contact?.mapAddress ?? (address || "Come by and say hello.")}</h2>{note}<div className="ss-contact-grid"><div>{address && <p>{address}</p>}{contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}{hours.map((entry) => <p key={entry.day}><strong>{entry.day}</strong> {entry.value}</p>)}{mapHref && <a href={mapHref} rel="noreferrer" target="_blank">Get directions ↗</a>}</div><div>{socials.links.map((link) => <a href={link.url} key={link.label} rel="noreferrer" target="_blank">{link.label} ↗</a>)}{socials.handles.map((item) => <p key={item.label}>{item.label}: {item.value}</p>)}</div></div></section>;
  }
  return null;
}

export function SundaySocialRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="ss-site"><h1>Sunday Social</h1><p>This template preview is unavailable.</p></main>;
  const content = parsed.data;
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const pathname = new URL(context.navigation.path, "https://preview.invalid").pathname;
  const productList = pathname === `${base}/products` || pathname === `${base}/products/`;
  const productSlug = pathname.startsWith(`${base}/products/`) && !productList ? pathname.slice(`${base}/products/`.length) : undefined;
  const product = content.productCatalog.products.find((entry) => entry.slug === productSlug && entry.publicationStatus === "published");
  if (productList) return <main className="ss-site" data-color-palette={isBuiltInCafeOriginalPalette(content, "ss") ? "original" : "custom"} style={builtInCafeStyle(content, "ss")}><header className="ss-header"><a className="ss-wordmark" href={base}>{content.businessName}</a><nav>{cafeNavigation(content).map((item) => <a href={item.href} key={item.id}>{item.label}</a>)}</nav></header><section className="ss-product-list"><p className="ss-kicker">{content.businessName}</p><h1>{content.productCatalog.title}</h1><p>{content.productCatalog.description}</p>{publishedProductGroups(content).map((group) => <section className="ss-product-group" id={group.id} key={group.id}><h2>{group.name}</h2><div className="ss-product-list-grid">{group.products.map((entry) => <a className="ss-product-card" href={`${base}/products/${entry.slug}`} key={entry.id}><ReferenceSafeImage alt={entry.images[0]?.alt ?? entry.name} src={context.media.resolve(entry.images[0]!.imageUrl)}/><strong>{entry.name}</strong><span>{entry.shortDescription}</span><b>{entry.salePrice ?? entry.price} {content.productCatalog.currency}</b></a>)}</div></section>)}</section></main>;
  if (product) return <main className="ss-site" data-color-palette={isBuiltInCafeOriginalPalette(content, "ss") ? "original" : "custom"} style={builtInCafeStyle(content, "ss")}><header className="ss-header"><a className="ss-wordmark" href={base}>{content.businessName}</a><nav>{cafeNavigation(content).map((item) => <a href={item.href} key={item.id}>{item.label}</a>)}</nav></header><article className="ss-product-detail"><div className="ss-product-detail-images">{product.images.map((entry) => <ReferenceSafeImage key={entry.id} alt={entry.alt} src={context.media.resolve(entry.imageUrl)}/>)}</div><div><p className="ss-kicker">{content.productCatalog.categories.find((entry) => entry.id === product.categoryId)?.name ?? content.productCatalog.title}</p><h1>{product.name}</h1><p>{product.description}</p><p>{product.availability}</p><strong>{product.salePrice ?? product.price} {content.productCatalog.currency}</strong>{productInquiryHref(content, product.name) && <a className="ss-whatsapp-link" href={productInquiryHref(content, product.name)!} rel="noreferrer" target="_blank">Ask about this product on WhatsApp</a>}{product.colors.length > 0 && <p>Colors: {product.colors.join(", ")}</p>}{product.variants.map((variant) => <p key={variant.id}>{variant.name}: {variant.options.join(", ")}</p>)}{product.specifications.map((specification) => <p key={specification.name}>{specification.name}: {specification.value}</p>)}<a href={base}>Back to Sunday Social</a></div></article></main>;
  const page = currentCafePage(content, context.navigation.path);
  if (page.id !== "home") return <SundayPage content={content} context={context} page={page}/>;
  const visit = content.contact;
  const orderedSections = visibleCafeSections(content);
  const knownPageSectionIds = new Set(content.presentation.sections.map((section) => section.id));
  const homeExtraSections = page.sections.filter((section) => section.visible && !knownPageSectionIds.has(section.id));
  return <main className="ss-site" data-template-renderer="sunday-social" data-color-palette={isBuiltInCafeOriginalPalette(content, "ss") ? "original" : "custom"} style={builtInCafeStyle(content, "ss")}>
    <header className="ss-header"><a className="ss-wordmark" href={`/site/${encodeURIComponent(content.slug)}`}>
      {content.logo?.imageUrl ? <ReferenceSafeImage className="ss-logo" alt={content.logo.imageAlt ?? ""} src={context.media.resolve(content.logo.imageUrl)}/> : null}<span>{content.businessName}<small>{content.description}</small></span>
    </a><nav aria-label="Sunday Social navigation">{cafeNavigation(content).map((item) => <a href={item.href} key={item.id}>{item.label}</a>)}</nav></header>
    {orderedSections.map((section) => <HomeSection content={content} context={context} section={section} key={section.id}/>)}
    {homeExtraSections.map((section) => <section className="ss-custom-section" id={section.id} key={section.id}><p className="ss-kicker">Home</p><h2>{section.title}</h2><p>{section.body}</p></section>)}
    <footer className="ss-footer" id="footer"><div><p className="ss-kicker">Your table is waiting</p><h2>Come as you are.</h2></div><div className="ss-footer-contact"><p>{addressText(content)}<br/>{visit?.phone}<br/>{visit?.email}</p><p>{content.description}</p><a href={`mailto:${visit?.email ?? ""}`}>Say hello <span aria-hidden="true">↗</span></a></div><div className="ss-footer-bottom"><strong>{content.businessName}</strong><span>{content.featuredMenu.title}</span><span>© {new Date().getFullYear()} {content.businessName}</span></div></footer>
  </main>;
}
