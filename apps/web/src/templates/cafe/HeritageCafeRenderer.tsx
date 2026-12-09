import { CafeWebsiteContentV3Schema, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { BuiltInCafeCustomPage, BuiltInCafeFooter, BuiltInCafeHeader, BuiltInCafeReveal, type BuiltInCafeContent } from "./BuiltInCafeChrome";
import { ReferenceSafeImage } from "./ReferenceSafeImage";
import { actionHref, addressText, builtInCafeStyle, currentCafePage, isBuiltInCafeOriginalPalette, openingHoursText, pageSectionCopy, productInquiryHref, publishedProductGroups, socialLinks, visibleCafeSections } from "./builtInCafeContent";
import "./heritageCafe.css";
import "./heritageCafeRedesign.css";

type Content = CafeWebsiteContentV3;
type Section = Content["presentation"]["sections"][number];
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

  if (section.type === "about" && content.about && (content.about.story.trim() || content.about.imageUrl || content.about.details?.some((detail) => detail.trim()))) return <BuiltInCafeReveal><section className="heritage-story" id={section.id}>
    <div className="heritage-story-ritual"><span className="heritage-story-index">01 <i/> {section.title}</span><figure className="heritage-story-image">{content.about.imageUrl ? <ReferenceSafeImage src={context.media.resolve(content.about.imageUrl)} alt={content.about.imageAlt || `${content.businessName} story`}/> : <div className="heritage-image-placeholder" role="img" aria-label={`${content.businessName} story image unavailable`}>Coffee / welcome / together</div>}<figcaption>{content.about.imageAlt || content.about.title || content.businessName}</figcaption></figure><span className="heritage-image-seal" aria-hidden="true"> buna </span></div>
    <div className="heritage-story-copy"><p className="heritage-eyebrow">{content.businessName}</p><h2>{content.about.title || section.title}</h2>{content.about.story && <p className="heritage-story-lead">{content.about.story}</p>}{content.about.supportingDescription && <blockquote>{content.about.supportingDescription}</blockquote>}{copy?.body && <p>{copy.body}</p>}{content.about.details?.length ? <ol>{content.about.details.map((detail, index) => <li key={`${index}-${detail}`}><span>0{index + 1}</span>{detail}</li>)}</ol> : null}</div>
  </section></BuiltInCafeReveal>;

  if (section.type === "menu") {
    const categories = content.menu?.categories ?? [];
    const featured = categories.flatMap((category) => category.items).filter((item) => item.featured);
    const featuredProducts = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
    return <BuiltInCafeReveal><section className="heritage-menu" id={section.id}>
      <header className="heritage-menu-heading"><p className="heritage-eyebrow">02 / {section.title}</p><h2>{content.menu?.title || section.title}</h2><p>{content.menu?.intro || copy?.body || "Prepared with care and made to be shared."}</p>{content.featuredMenu.enabled && content.featuredMenu.title && <strong className="heritage-featured-title">{content.featuredMenu.title}</strong>}{content.featuredMenu.intro && <span>{content.featuredMenu.intro}</span>}</header>
      {content.featuredMenu.enabled && featured.length > 0 && <div className="heritage-coffee-selection"><div className="heritage-coffee-selection-heading"><span>From the coffee table</span><p>{content.featuredMenu.intro}</p></div>{featured.slice(0, 3).map((item, index) => <article className={`heritage-featured-item heritage-featured-item--${index + 1}`} key={item.id}><div className="heritage-featured-photo"><ReferenceSafeImage src={item.imageUrl ? context.media.resolve(item.imageUrl) : undefined} alt={item.imageAlt || item.name}/></div><div className="heritage-featured-copy"><span>0{index + 1} / {content.featuredMenu.title || "House selection"}</span><h3>{item.name}</h3>{item.description && <p>{item.description}</p>}<b>{item.price.amount} {item.price.currency}</b></div></article>)}</div>}
      {categories.length > 0 ? <div className="heritage-category-list">{categories.map((category, index) => <article className="heritage-category" key={category.id}><header><span className="heritage-category-number">0{index + 1}</span><div><h3>{category.name}</h3>{category.description && <p>{category.description}</p>}</div></header>{category.items.length > 0 ? <ol>{category.items.map((item) => <li className="heritage-menu-item" key={item.id}>{item.imageUrl && <ReferenceSafeImage src={context.media.resolve(item.imageUrl)} alt={item.imageAlt || item.name}/>}<div><h4>{item.name}</h4>{item.description && <p>{item.description}</p>}</div><b>{item.price.amount} <small>{item.price.currency}</small></b></li>)}</ol> : <p className="heritage-empty">New selections coming soon.</p>}</article>)}</div> : <p className="heritage-empty">Our menu is being prepared. Please contact us for today’s selection.</p>}
      {content.productCatalog.showFeaturedOnHome && featuredProducts.length > 0 && <section className="heritage-products"><div className="heritage-products-intro"><p className="heritage-eyebrow">TO TAKE HOME</p><h3>{content.productCatalog.title}</h3><p>{content.productCatalog.description}</p></div><div className="heritage-products-gallery">{featuredProducts.map((product, index) => <a className={`heritage-product-card heritage-product-card--${index + 1}`} href={`${base}/products/${product.slug}`} key={product.id}><ReferenceSafeImage src={context.media.resolve(product.images[0]!.imageUrl)} alt={product.images[0]!.alt}/><strong>{product.name}</strong><span>{product.shortDescription}</span><b>{product.salePrice ?? product.price} {content.productCatalog.currency}</b></a>)}</div></section>}
    </section></BuiltInCafeReveal>;
  }

  if (section.type === "gallery") return content.gallery?.images.length ? <BuiltInCafeReveal><section className="heritage-gallery" id={section.id}>
    <div className="heritage-gallery-heading"><p className="heritage-eyebrow">03 / {section.title}</p><h2>{content.gallery.title}</h2><p>{content.gallery.intro || copy?.body}</p></div>
    <div className="heritage-gallery-sequence">{content.gallery.images.map((image, index) => <figure className={`heritage-gallery-item heritage-gallery-item--${(index % 5) + 1}`} key={image.id}><ReferenceSafeImage src={context.media.resolve(image.imageUrl)} alt={image.alt}/><figcaption><span>0{index + 1} / {content.businessName}</span>{image.caption}</figcaption></figure>)}</div>
  </section></BuiltInCafeReveal> : null;

  if (section.type === "faq") return content.faq?.questions.length ? <BuiltInCafeReveal><section className="heritage-faq" id={section.id}><div><p className="heritage-eyebrow">A NOTE FOR YOUR VISIT</p><h2>{content.faq.title}</h2>{copy?.body && <p>{copy.body}</p>}</div><div>{content.faq.questions.map((item) => <details key={item.id}><summary>{item.question}<span aria-hidden="true">+</span></summary><p>{item.answer}</p></details>)}</div></section></BuiltInCafeReveal> : null;

  if (section.type === "custom") {
    const custom = content.customSections?.find((item) => item.id === section.id);
    return custom && (custom.body.trim() || custom.imageUrl) ? <BuiltInCafeReveal><section className="heritage-custom" id={section.id}><p className="heritage-eyebrow">{section.title}</p><h2>{custom.title}</h2>{custom.body && <p>{custom.body}</p>}{custom.imageUrl && <ReferenceSafeImage src={context.media.resolve(custom.imageUrl)} alt={custom.imageAlt || custom.title}/>}</section></BuiltInCafeReveal> : null;
  }

  if (section.type === "contact") {
    const address = addressText(content);
    const socials = socialLinks(content);
    const hours = openingHoursText(content);
    const contact = content.contact;
    const mapHref = contact?.mapEnabled ? contact.mapUrl ?? (contact.mapCoordinates
      ? `https://www.google.com/maps?q=${contact.mapCoordinates.latitude},${contact.mapCoordinates.longitude}`
      : contact.mapAddress ? `https://www.google.com/maps?q=${encodeURIComponent(contact.mapAddress)}` : undefined) : undefined;
    const hasDetails = Boolean(address || contact?.phone || contact?.email || hours.length || socials.links.length || socials.handles.length || mapHref);
    return hasDetails ? <BuiltInCafeReveal><section className="heritage-contact" id={section.id}><div className="heritage-contact-invitation"><p className="heritage-eyebrow">04 / {section.title}</p><h2>{contact?.mapAddress || address || content.businessName}</h2><p>{copy?.body || content.description}</p></div><div className="heritage-contact-ledger">{address && <p className="heritage-contact-address">{address}</p>}{contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}{contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}{hours.map((item) => <span key={item.day}><b>{item.day}</b> {item.value}</span>)}{mapHref && <a href={mapHref} rel="noreferrer" target="_blank">Find the coffee house ↗</a>}{socials.links.map((item) => <a key={`${item.label}-${item.url}`} href={item.url} rel="noreferrer" target="_blank">{item.label} ↗</a>)}{socials.handles.map((item) => <span key={item.label}>{item.label}: {item.value}</span>)}</div><span className="heritage-contact-mark" aria-hidden="true">✳</span></section></BuiltInCafeReveal> : null;
  }
  return null;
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
  return <main className="heritage-site" data-template-renderer="cafe-heritage" data-color-palette={isBuiltInCafeOriginalPalette(content, "heritage") ? "original" : "custom"} data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} style={builtInCafeStyle(content, "heritage")}>
    <BuiltInCafeHeader content={content} context={context} prefix="heritage" base={base}/>
    <div className="heritage-social-links" aria-label={`${content.businessName} social links`}>{socialLinks(content).links.map((link) => <a key={`${link.label}-${link.url}`} href={link.url} rel="noreferrer" target="_blank" aria-label={link.label}>{link.label.slice(0, 1)}</a>)}</div>
    {visibleCafeSections(content).map((section) => <HeritageSection key={section.id} content={content} context={context} section={section} base={base}/>)}
    {extraSections.map((section) => <BuiltInCafeReveal key={section.id}><section className="heritage-custom" id={section.id}><p className="heritage-eyebrow">{section.title}</p><h2>{section.title}</h2><p>{section.body}</p></section></BuiltInCafeReveal>)}
    {context.actions.publicReviews && <div className="heritage-reviews">{context.actions.publicReviews}</div>}
    <BuiltInCafeFooter content={content} prefix="heritage"/>
  </main>;
}
