import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { ReferenceSafeImage } from "./ReferenceSafeImage";
import { BuiltInCafeFooter, BuiltInCafeHeader, BuiltInCafeReveal } from "./BuiltInCafeChrome";
import { actionHref, addressText, builtInCafeStyle, currentCafePage, isBuiltInCafeOriginalPalette, openingHoursText, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks, visibleCafeSections } from "./builtInCafeContent";
import "./builtInCafeTemplates.css";
import "./butterCrumbResponsive.css";
import "./butterCrumbRedesign.css";

type Section = CafeWebsiteContentV3["presentation"]["sections"][number];
type Content = CafeWebsiteContentV3;

function ButterPage({ content, context, page, base }: { content: Content; context: PublicRendererContext; page: Content["pages"][number]; base: string }) {
  return <main className="bc-site" data-template-renderer="butter-crumb" data-color-palette={isBuiltInCafeOriginalPalette(content, "bc") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "bc")}>
    <BuiltInCafeHeader content={content} context={context} prefix="bc" base={base}/>
    <article className="bc-page-copy"><p className="bc-overline">{content.businessName}</p><h1>{page.title}</h1>{page.sections.filter((section) => section.visible && section.body.trim()).map((section) => <section key={section.id}><h2>{section.title}</h2><p>{section.body}</p></section>)}</article>
    <BuiltInCafeFooter content={content} prefix="bc"/>
  </main>;
}

function ProductList({ content, context, base }: { content: Content; context: PublicRendererContext; base: string }) {
  return <main className="bc-site" data-template-renderer="butter-crumb" data-color-palette={isBuiltInCafeOriginalPalette(content, "bc") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "bc")}><BuiltInCafeHeader content={content} context={context} prefix="bc" base={base}/>
    <section className="bc-product-list"><p className="bc-overline">{content.businessName}</p><h1>{content.productCatalog.title}</h1><p>{content.productCatalog.description}</p>
      {publishedProductGroups(content).map((group) => <section className="bc-product-group" id={group.id} key={group.id}><h2>{group.name}</h2><div className="bc-product-grid">{group.products.map((product) => <a className="bc-product-card" href={`${base}/products/${product.slug}`} key={product.id}><ReferenceSafeImage alt={product.images[0]!.alt} src={context.media.resolve(product.images[0]!.imageUrl)}/><strong>{product.name}</strong><span>{product.shortDescription}</span><b>{product.salePrice ?? product.price} {content.productCatalog.currency}</b></a>)}</div></section>)}
    </section><BuiltInCafeFooter content={content} prefix="bc"/>
  </main>;
}

function ProductDetail({ content, context, base, product }: { content: Content; context: PublicRendererContext; base: string; product: Content["productCatalog"]["products"][number] }) {
  const category = content.productCatalog.categories.find((entry) => entry.id === product.categoryId);
  const inquiry = productInquiryHref(content, product.name);
  return <main className="bc-site" data-template-renderer="butter-crumb" data-color-palette={isBuiltInCafeOriginalPalette(content, "bc") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "bc")}><BuiltInCafeHeader content={content} context={context} prefix="bc" base={base}/>
    <article className="bc-product-detail"><div className="bc-product-detail-images">{product.images.map((image) => <ReferenceSafeImage key={image.id} alt={image.alt} src={context.media.resolve(image.imageUrl)}/>)}</div><div><a className="bc-overline" href={`${base}/products#${category?.slug ?? "other-products"}`}>{category?.name ?? content.productCatalog.title}</a><h1>{product.name}</h1><p>{product.description}</p><p>{product.availability}</p><b>{product.salePrice ?? product.price} {content.productCatalog.currency}</b>{inquiry && <a className="bc-whatsapp-link" href={inquiry} rel="noreferrer" target="_blank">Ask about this product on WhatsApp</a>}{product.colors.length > 0 && <p>{product.colors.join(", ")}</p>}{product.variants.map((variant) => <p key={variant.id}>{variant.name}: {variant.options.join(", ")}</p>)}{product.specifications.map((specification) => <p key={specification.name}>{specification.name}: {specification.value}</p>)}<a href={base}>Back to the bakery</a></div></article>
    <BuiltInCafeFooter content={content} prefix="bc"/>
  </main>;
}

function ButterSection({ content, context, section, base }: { content: Content; context: PublicRendererContext; section: Section; base: string }) {
  const pageCopy = pageSectionCopy(content, "home", section.id);
  const note = pageCopy?.body ? <p className="bc-section-note">{pageCopy.body}</p> : null;
  if (section.type === "home") return <section className="bc-hero" id={section.id} key={section.id}><div className="bc-hero-copy"><p className="bc-overline">{section.title}</p><h1>{content.hero.title}</h1><p>{content.hero.description}</p>{note}<a className="bc-button" href={actionHref(content.hero.primaryActionHref, "#menu")}>{content.hero.primaryActionLabel ?? "Explore the bakery"} <span aria-hidden="true">↗</span></a>{content.hero.secondaryActionLabel && <a className="bc-button bc-button--secondary" href={actionHref(content.hero.secondaryActionHref, "#contact")}>{content.hero.secondaryActionLabel} <span aria-hidden="true">↗</span></a>}{content.hero.supportingNote && <span className="bc-hero-note">{content.hero.supportingNote}</span>}</div><div className="bc-hero-image"><ReferenceSafeImage alt={content.hero.imageAlt ?? "Warm bakery café interior"} src={content.hero.imageUrl ? context.media.resolve(content.hero.imageUrl) : "/assets/templates/butter-crumb/hero-bakery.webp"} style={{ objectPosition: content.hero.imagePosition ?? "center 55%" }}/>{content.hero.secondaryImageUrl && <ReferenceSafeImage className="bc-secondary-hero" alt={content.hero.secondaryImageAlt ?? ""} src={context.media.resolve(content.hero.secondaryImageUrl)}/>}{content.hero.supportingNote && <span className="bc-image-stamp">{content.hero.supportingNote}</span>}</div>{content.featuredMenu.intro && <span className="bc-hero-bottom">{content.featuredMenu.intro}</span>}</section>;
  if (section.type === "about" && content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim()))) return <section className="bc-story" id={section.id} key={section.id}>
    <div className="bc-story-plate"><span className="bc-story-plate-index">01 / {section.title}</span><ReferenceSafeImage className="bc-story-image" alt={content.about.imageAlt ?? "Bakery ingredients prepared for baking"} src={content.about.imageUrl ? context.media.resolve(content.about.imageUrl) : "/assets/templates/butter-crumb/bakery-preparation.webp"}/><span className="bc-story-image-caption">{content.about.title || content.businessName}</span></div>
    <div className="bc-story-copy"><p className="bc-overline">{content.businessName}</p><h2>{content.about.title || section.title}</h2>{content.about.story && <p className="bc-story-lead">{content.about.story}</p>}{content.about.supportingDescription && <p>{content.about.supportingDescription}</p>}{note}{content.about.details?.length ? <ul>{content.about.details.map((detail, index) => <li key={`${detail}-${index}`}>{detail}</li>)}</ul> : null}</div>
  </section>;
  if (section.type === "menu" && content.menu?.categories.length) {
    const featured = content.menu.categories.flatMap((category) => category.items).filter((item) => item.featured);
    const featuredProducts = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
    return <section className="bc-menu" id={section.id} key={section.id}>
      <header className="bc-menu-title"><p className="bc-overline">{section.title}</p><h2>{content.menu.title}</h2>{content.menu.intro && <p>{content.menu.intro}</p>}{note}</header>
      {content.featuredMenu.enabled && featured.length > 0 && <div className="bc-featured-bakes"><div className="bc-featured-bakes-heading"><p className="bc-overline">{content.featuredMenu.title || "Fresh from the oven"}</p>{content.featuredMenu.intro && <p>{content.featuredMenu.intro}</p>}</div>{featured.slice(0, 3).map((item, index) => <article className={`bc-featured-bake bc-featured-bake--${index + 1}`} key={item.id}><div className="bc-featured-bake-photo"><ReferenceSafeImage alt={item.imageAlt || item.name} src={item.imageUrl ? context.media.resolve(item.imageUrl) : undefined}/></div><div className="bc-featured-bake-copy"><span>0{index + 1} / {content.menu?.title}</span><h3>{item.name}</h3>{item.description && <p>{item.description}</p>}<b>{item.price.amount} {item.price.currency}</b></div></article>)}</div>}
      <div className="bc-bakery-menu">{content.menu.categories.map((category, index) => <article className="bc-bakery-menu-category" key={category.id}><header><span className="bc-bakery-menu-number">0{index + 1}</span><div><h3>{category.name}</h3>{category.description && <p>{category.description}</p>}</div></header><div className="bc-bakery-menu-items">{category.items.map((item) => <div className="bc-bakery-menu-item" key={item.id}>{item.imageUrl && <ReferenceSafeImage alt={item.imageAlt || item.name} src={context.media.resolve(item.imageUrl)}/>}<div><h4>{item.name}</h4>{item.description && <p>{item.description}</p>}</div><b>{item.price.amount} <small>{item.price.currency}</small></b></div>)}</div></article>)}</div>
      {content.productCatalog.showFeaturedOnHome && featuredProducts.length > 0 && <section className="bc-take-home"><div className="bc-take-home-intro"><p className="bc-overline">A few things to take home</p><h3>{content.productCatalog.title}</h3><p>{content.productCatalog.description}</p></div><div className="bc-take-home-products">{featuredProducts.map((product, index) => <a className={`bc-take-home-product bc-take-home-product--${index + 1}`} href={`${base}/products/${product.slug}`} key={product.id}><ReferenceSafeImage alt={product.images[0]!.alt} src={context.media.resolve(product.images[0]!.imageUrl)}/><strong>{product.name}</strong><span>{product.shortDescription}</span><b>{product.salePrice ?? product.price} {content.productCatalog.currency}</b></a>)}</div></section>}
    </section>;
  }
  if (section.type === "gallery") return content.gallery?.images.length ? <section className="bc-gallery" id={section.id} key={section.id}><header className="bc-gallery-heading"><p className="bc-overline">{section.title}</p><h2>{content.gallery.title}</h2>{content.gallery.intro && <p>{content.gallery.intro}</p>}{note}</header><div className="bc-gallery-story">{content.gallery.images.map((entry, index) => <figure className={`bc-gallery-frame bc-gallery-frame--${(index % 5) + 1}`} key={entry.id}><ReferenceSafeImage alt={entry.alt} src={context.media.resolve(entry.imageUrl)}/>{entry.caption && <figcaption><span>0{index + 1}</span>{entry.caption}</figcaption>}</figure>)}</div></section> : null;
  if (section.type === "faq") return content.faq?.questions.length ? <section className="bc-faq" id={section.id} key={section.id}><div className="bc-faq-intro"><p className="bc-overline">{section.title}</p><h2>{content.faq.title}</h2>{note}</div><div className="bc-faq-list">{content.faq.questions.map((item, index) => <details key={item.id}><summary><span>0{index + 1}</span>{item.question}<b aria-hidden="true">+</b></summary><p>{item.answer}</p></details>)}</div></section> : null;
  if (section.type === "custom") {
    const custom = content.customSections?.find((entry) => entry.id === section.id);
    return custom && (custom.body.trim() || custom.imageUrl) ? <section className="bc-custom-section" id={section.id} key={section.id}><p className="bc-overline">{section.title}</p><h2>{custom.title}</h2>{custom.body && <p>{custom.body}</p>}{custom.imageUrl && <ReferenceSafeImage alt={custom.imageAlt ?? custom.title} src={context.media.resolve(custom.imageUrl)}/>}</section> : null;
  }
  if (section.type === "contact") {
    const contact = content.contact;
    const socials = socialLinks(content);
    const hours = openingHoursText(content);
    const address = addressText(content);
    const mapHref = contact?.mapEnabled ? (contact.mapUrl ?? (contact.mapCoordinates ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}` : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined)) : undefined;
    const hasContact = Boolean(address || contact?.phone || contact?.email || hours.length || socials.links.length || socials.handles.length || mapHref);
    return hasContact ? <section className="bc-contact" id={section.id} key={section.id}><div className="bc-contact-title"><p className="bc-overline">{section.title}</p><h2>{contact?.mapAddress ?? (address || content.businessName)}</h2>{note}</div><div className="bc-contact-details"><div className="bc-contact-primary">{address && <p>{address}</p>}{contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}{mapHref && <a href={mapHref} rel="noreferrer" target="_blank">Get directions ↗</a>}</div><div className="bc-contact-hours">{hours.map((entry) => <p key={entry.day}><strong>{entry.day}</strong><span>{entry.value}</span></p>)}</div><div className="bc-contact-socials">{socials.links.map((link) => <a href={link.url} key={link.label} rel="noreferrer" target="_blank">{link.label} ↗</a>)}{socials.handles.map((item) => <p key={item.label}>{item.label}: {item.value}</p>)}</div></div></section> : null;
  }
  return null;
}

export function ButterCrumbRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="bc-site"><h1>Butter & Crumb</h1><p>This template preview is unavailable.</p></main>;
  const content = parsed.data;
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const pathname = new URL(context.navigation.path, "https://preview.invalid").pathname;
  const productListPath = pathname === `${base}/products` || pathname === `${base}/products/`;
  const productSlug = pathname.startsWith(`${base}/products/`) && !productListPath ? pathname.slice(`${base}/products/`.length) : undefined;
  const product = content.productCatalog.products.find((entry) => entry.slug === productSlug && entry.publicationStatus === "published");
  if (productListPath && content.productCatalog.products.some((entry) => entry.publicationStatus === "published")) return <ProductList content={content} context={context} base={base}/>;
  if (product) return <ProductDetail content={content} context={context} base={base} product={product}/>;
  const page = currentCafePage(content, context.navigation.path);
  if (page.id !== "home") return <ButterPage content={content} context={context} page={page} base={base}/>;
  const home = content.pages.find((entry) => entry.id === "home");
  const knownIds = new Set(content.presentation.sections.map((section) => section.id));
  const extras = home?.sections.filter((section) => section.visible && section.body.trim() && !knownIds.has(section.id)) ?? [];
  return <main className="bc-site bc-site--home" data-template-renderer="butter-crumb" data-color-palette={isBuiltInCafeOriginalPalette(content, "bc") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "bc")}>
    <BuiltInCafeHeader content={content} context={context} prefix="bc" base={base}/>
    {visibleCafeSections(content).map((section) => <BuiltInCafeReveal key={section.id}><ButterSection content={content} context={context} section={section} base={base}/></BuiltInCafeReveal>)}
    {extras.map((section) => <section className="bc-custom-section" id={section.id} key={section.id}><p className="bc-overline">Home</p><h2>{section.title}</h2><p>{section.body}</p></section>)}
    {context.actions.publicReviews && <div className="bc-reviews">{context.actions.publicReviews}</div>}
    <BuiltInCafeFooter content={content} prefix="bc"/>
  </main>;
}
