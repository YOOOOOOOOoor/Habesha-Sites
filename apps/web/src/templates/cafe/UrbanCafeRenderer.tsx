import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { BuiltInCafeCustomPage, BuiltInCafeFooter, BuiltInCafeHeader, BuiltInCafeReveal, type BuiltInCafeContent } from "./BuiltInCafeChrome";
import { ReferenceSafeImage } from "./ReferenceSafeImage";
import { actionHref, addressText, builtInCafeStyle, currentCafePage, isBuiltInCafeOriginalPalette, openingHoursText, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks, visibleCafeSections } from "./builtInCafeContent";
import "./urbanCafe.css";
import "./urbanCafeRedesign.css";

type Content = CafeWebsiteContentV3;
type Section = Content["presentation"]["sections"][number];
const heroFallback = "/assets/templates/butter-crumb/baker-workspace.webp";

function UrbanSection({ content, context, section, base }: { content: Content; context: PublicRendererContext; section: Section; base: string }) {
  const copy = pageSectionCopy(content, "home", section.id);
  if (section.type === "home") return <BuiltInCafeReveal><section className="urban-hero" id={section.id} data-headline={content.hero.title}>
    <div className="urban-hero-copy"><p className="urban-eyebrow">{section.title} <span>â€” {content.businessName}</span></p><h1>{content.hero.title}</h1><p className="urban-hero-description">{content.hero.description}</p>{copy?.body && <p className="urban-hero-note">{copy.body}</p>}
      <div className="urban-actions"><a className="urban-button" href={actionHref(content.hero.primaryActionHref, "#menu")}>{content.hero.primaryActionLabel || content.menu?.title || "Explore the menu"}<span aria-hidden="true">â†—</span></a>{content.hero.secondaryActionLabel && <a className="urban-text-link" href={actionHref(content.hero.secondaryActionHref, "#contact")}>{content.hero.secondaryActionLabel} â†—</a>}</div>
      {content.hero.supportingNote && <p className="urban-supporting-note">{content.hero.supportingNote}</p>}
    </div>
    <div className="urban-hero-art"><ReferenceSafeImage className="urban-hero-image" src={content.hero.imageUrl ? context.media.resolve(content.hero.imageUrl) : heroFallback} alt={content.hero.imageAlt || `${content.businessName} cafÃ© interior`} style={{ objectPosition: content.hero.imagePosition ?? "center 55%" }}/>
      {content.hero.secondaryImageUrl && <ReferenceSafeImage className="urban-hero-inset" src={context.media.resolve(content.hero.secondaryImageUrl)} alt={content.hero.secondaryImageAlt || `${content.businessName} coffee detail`}/>}
      <span className="urban-image-index">01 <i/> {content.businessName}</span>
    </div><span className="urban-hero-side-note" aria-hidden="true">COFFEE / FOOD / PEOPLE</span>
  </section></BuiltInCafeReveal>;

  if (section.type === "about" && content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim()))) return <BuiltInCafeReveal><section className="urban-about" id={section.id}>
    <div className="urban-about-mast"><span className="urban-about-index">01 / {section.title}</span><p className="urban-eyebrow">{content.businessName}</p><h2>{content.about.title || section.title}</h2></div>
    <div className="urban-about-frame"><ReferenceSafeImage src={content.about.imageUrl ? context.media.resolve(content.about.imageUrl) : "/assets/ethiopian-coffee-ceremony.webp"} alt={content.about.imageAlt || `${content.businessName} story`}/><span>{content.businessName}</span></div>
    <div className="urban-about-copy">{content.about.story && <p className="urban-about-story">{content.about.story}</p>}{content.about.supportingDescription && <p>{content.about.supportingDescription}</p>}{copy?.body && <p>{copy.body}</p>}{content.about.details?.length ? <ul>{content.about.details.map((detail, index) => <li key={`${index}-${detail}`}><span>0{index + 1}</span>{detail}</li>)}</ul> : null}</div>
  </section></BuiltInCafeReveal>;

  if (section.type === "menu") {
    const categories = content.menu?.categories ?? [];
    const favorites = categories.flatMap((category) => category.items).filter((item) => item.featured);
    const featuredProducts = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
    return <BuiltInCafeReveal><section className="urban-menu" id={section.id}>
      <header className="urban-menu-heading"><p className="urban-eyebrow">02 / {section.title}</p><h2>{content.menu?.title || section.title}</h2><div className="urban-menu-intro"><p>{content.menu?.intro || copy?.body || "Made to order, with good ingredients and a little time."}</p>{content.featuredMenu.enabled && content.featuredMenu.title && <strong>{content.featuredMenu.title}</strong>}{content.featuredMenu.intro && <span>{content.featuredMenu.intro}</span>}</div></header>
      {favorites.length > 0 && content.featuredMenu.enabled && <div className="urban-featured-grid">{favorites.slice(0, 3).map((item, index) => <article className={`urban-featured urban-featured--${index + 1}`} key={item.id}><div className="urban-featured-photo"><ReferenceSafeImage src={item.imageUrl ? context.media.resolve(item.imageUrl) : undefined} alt={item.imageAlt || item.name}/><span>0{index + 1}</span></div><div className="urban-featured-copy"><p className="urban-eyebrow">{content.featuredMenu.title || "On the bar"}</p><h3>{item.name}</h3>{item.description && <p>{item.description}</p>}<b>{item.price.amount} {item.price.currency}</b></div></article>)}</div>}
      {categories.length ? <div className="urban-category-ledger">{categories.map((category, index) => <article className="urban-category" key={category.id}><header><span>0{index + 1}</span><div><h3>{category.name}</h3>{category.description && <p>{category.description}</p>}</div></header>{category.items.length ? <ol>{category.items.map((item) => <li className="urban-menu-item" key={item.id}>{item.imageUrl && <ReferenceSafeImage src={context.media.resolve(item.imageUrl)} alt={item.imageAlt || item.name}/>}<div><h4>{item.name}</h4>{item.description && <p>{item.description}</p>}</div><b>{item.price.amount} <small>{item.price.currency}</small></b></li>)}</ol> : <p className="urban-empty">New selections coming soon.</p>}</article>)}</div> : <p className="urban-empty">Our menu is being prepared. Please get in touch for todayâ€™s selection.</p>}
      {content.productCatalog.showFeaturedOnHome && featuredProducts.length > 0 && <section className="urban-products"><div className="urban-products-heading"><p className="urban-eyebrow">Take a little home</p><h3>{content.productCatalog.title}</h3><p>{content.productCatalog.description}</p></div><div className="urban-products-rail">{featuredProducts.map((product, index) => <a className={`urban-product-card urban-product-card--${index + 1}`} href={`${base}/products/${product.slug}`} key={product.id}><ReferenceSafeImage src={context.media.resolve(product.images[0]!.imageUrl)} alt={product.images[0]!.alt}/><strong>{product.name}</strong><span>{product.shortDescription}</span><b>{product.salePrice ?? product.price} {content.productCatalog.currency}</b></a>)}</div></section>}
    </section></BuiltInCafeReveal>;
  }

  if (section.type === "gallery") return content.gallery?.images.length ? <BuiltInCafeReveal><section className="urban-gallery" id={section.id}>
    <div className="urban-gallery-heading"><p className="urban-eyebrow">03 / {section.title}</p><h2>{content.gallery.title}</h2><p>{content.gallery.intro || copy?.body}</p></div>
    <div className="urban-gallery-sequence">{content.gallery.images.map((image, index) => <figure className={`urban-gallery-item urban-gallery-item--${(index % 5) + 1}`} key={image.id}><ReferenceSafeImage src={context.media.resolve(image.imageUrl)} alt={image.alt}/><figcaption><span>0{index + 1} / {content.businessName}</span>{image.caption}</figcaption></figure>)}</div>
  </section></BuiltInCafeReveal> : null;

  if (section.type === "faq") return content.faq?.questions.length ? <BuiltInCafeReveal><section className="urban-faq" id={section.id}><div className="urban-faq-head"><p className="urban-eyebrow">{section.title}</p><h2>{content.faq.title}</h2>{copy?.body && <p>{copy.body}</p>}</div><div className="urban-faq-tape">{content.faq.questions.map((item, index) => <details key={item.id}><summary><span>0{index + 1}</span>{item.question}<b aria-hidden="true">+</b></summary><p>{item.answer}</p></details>)}</div></section></BuiltInCafeReveal> : null;

  if (section.type === "custom") {
    const custom = content.customSections?.find((item) => item.id === section.id);
    return custom && (custom.body.trim() || custom.imageUrl) ? <BuiltInCafeReveal><section className="urban-custom" id={section.id}><p className="urban-eyebrow">{section.title}</p><h2>{custom.title}</h2>{custom.body && <p>{custom.body}</p>}{custom.imageUrl && <ReferenceSafeImage src={context.media.resolve(custom.imageUrl)} alt={custom.imageAlt || custom.title}/>}</section></BuiltInCafeReveal> : null;
  }

  if (section.type === "contact") {
    const address = addressText(content);
    const socials = socialLinks(content);
    const hours = openingHoursText(content);
    const mapHref = content.contact?.mapEnabled ? content.contact.mapUrl ?? (content.contact.mapCoordinates
      ? `https://www.google.com/maps?q=${content.contact.mapCoordinates.latitude},${content.contact.mapCoordinates.longitude}`
      : content.contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(content.contact.mapAddress)}` : undefined) : undefined;
    const contact = content.contact;
    const hasDetails = Boolean(address || contact?.phone || contact?.email || hours.length || socials.links.length || socials.handles.length || mapHref);
    return hasDetails ? <BuiltInCafeReveal><section className="urban-contact" id={section.id}><div className="urban-contact-lead"><p className="urban-eyebrow">04 / {section.title}</p><h2>{contact?.mapAddress || address || content.businessName}</h2><p>{copy?.body || content.description}</p></div><div className="urban-contact-strip">{address && <p>{address}</p>}{contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}{mapHref && <a href={mapHref} rel="noreferrer" target="_blank">Get directions â†—</a>}{hours.map((item) => <span key={item.day}><b>{item.day}</b> {item.value}</span>)}{socials.links.map((item) => <a key={`${item.label}-${item.url}`} href={item.url} rel="noreferrer" target="_blank">{item.label} â†—</a>)}{socials.handles.map((item) => <span key={item.label}>{item.label}: {item.value}</span>)}</div></section></BuiltInCafeReveal> : null;
  }
  return null;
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
    {product ? <article className="urban-product-detail"><div>{product.images.map((image) => <ReferenceSafeImage key={image.id} src={context.media.resolve(image.imageUrl)} alt={image.alt}/>)}</div><section><p className="urban-eyebrow">{content.businessName} / {product.availability}</p><h1>{product.name}</h1><p>{product.description}</p><strong>{product.salePrice ?? product.price} {content.productCatalog.currency}</strong>{product.colors.length > 0 && <p>{product.colors.join(" Â· ")}</p>}{product.variants.map((variant) => <p key={variant.id}>{variant.name}: {variant.options.join(", ")}</p>)}{product.specifications.map((spec) => <p key={spec.name}>{spec.name}: {spec.value}</p>)}{inquiry && <a className="urban-button" href={inquiry}>Ask about {product.name} â†—</a>}</section></article>
      : <section className="urban-product-list"><p className="urban-eyebrow">{content.businessName}</p><h1>{content.productCatalog.title}</h1><p>{content.productCatalog.description}</p>{publishedProductGroups(content).map((group) => <section key={group.id}><h2>{group.name}</h2><div>{group.products.map((item) => <a className="urban-product-card" href={`${productsPath}/${item.slug}`} key={item.id}><ReferenceSafeImage src={context.media.resolve(item.images[0]!.imageUrl)} alt={item.images[0]!.alt}/><strong>{item.name}</strong><span>{item.shortDescription}</span><b>{item.salePrice ?? item.price} {content.productCatalog.currency}</b></a>)}</div></section>)}</section>}
    <BuiltInCafeFooter content={content} prefix="urban"/>
  </main>;
}

export function UrbanCafeRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="urban-site"><h1>Urban</h1><p>This cafÃ© preview is unavailable.</p></main>;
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
  return <main className="urban-site" data-template-renderer="cafe-urban" data-color-palette={isBuiltInCafeOriginalPalette(content, "urban") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "urban")}>
    <div className="urban-poster">
      <BuiltInCafeHeader content={content} context={context} prefix="urban" base={base}/>
      {visibleSections.filter((section) => section.type === "home").map((section) => <UrbanSection key={section.id} content={content} context={context} section={section} base={base}/>)}
    </div>
    {visibleSections.filter((section) => section.type !== "home").map((section) => <UrbanSection key={section.id} content={content} context={context} section={section} base={base}/>)}
    {extraSections.map((section) => <BuiltInCafeReveal key={section.id}><section className="urban-custom" id={section.id}><p className="urban-eyebrow">{section.title}</p><h2>{section.title}</h2><p>{section.body}</p></section></BuiltInCafeReveal>)}
    {context.actions.publicReviews && <div className="urban-reviews">{context.actions.publicReviews}</div>}
    <BuiltInCafeFooter content={content} prefix="urban"/>
  </main>;
}
