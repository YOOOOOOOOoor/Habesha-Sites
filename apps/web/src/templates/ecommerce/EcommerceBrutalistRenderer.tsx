import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CafeWebsiteContentV3Schema, StoreOrderConfirmationSchema, type CafeWebsiteAnyContent, type Product } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { EcommerceCheckoutPage, EcommerceOrderConfirmation } from "./EcommerceCheckoutPage";
import "./ecommerceBrutalist.css";
import "./ecommerceCart.css";

type CartLine = { productId: string; quantity: number };
type SortMode = "featured" | "name" | "price-low" | "price-high";

function productHref(base: string, slug: string) { return `${base}/products/${encodeURIComponent(slug)}`; }
function price(value: string | number) { return `${new Intl.NumberFormat("en-ET", { maximumFractionDigits: 2 }).format(Number(value))} ETB`; }
function available(product: Product) { return product.availability !== "unavailable"; }
function readCart(value: string | null): CartLine[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((line): line is CartLine => Boolean(line && typeof line === "object" && typeof line.productId === "string" && Number.isSafeInteger(line.quantity) && line.quantity >= 1));
  } catch { return []; }
}

function ProductCard({ product, base, resolveImage }: { product: Product; base: string; resolveImage(source: string): string }) {
  const image = product.images[0];
  return <article className="eb-product-card">
    <a aria-label={`View ${product.name}`} className="eb-product-image-link" href={productHref(base, product.slug)}>
      {image ? <img alt={image.alt} loading="lazy" src={resolveImage(image.imageUrl)} /> : <span aria-hidden="true" className="eb-product-placeholder">{product.name.slice(0, 1)}</span>}
      {product.featured && <span className="eb-product-tag">Store pick</span>}
    </a>
    <div className="eb-product-info"><div><p className={`eb-product-category ${product.availability}`}>{product.availability === "unavailable" ? "Currently unavailable" : product.availability === "preorder" ? "Pre-order" : "Available"}</p><h3><a href={productHref(base, product.slug)}>{product.name}</a></h3><p className="eb-product-description">{product.shortDescription}</p></div>
      <div className="eb-product-bottom"><strong>{price(product.salePrice ?? product.price)}{product.salePrice && <> <del>{price(product.price)}</del></>}</strong><a aria-label={`View ${product.name}`} className="eb-product-arrow" href={productHref(base, product.slug)}>↗</a></div>
    </div>
  </article>;
}

export function EcommerceBrutalistRenderer({ context }: { context: PublicRendererContext }) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(context.content);
  if (!parsed.success) return <main className="eb-store"><h1>Storefront unavailable</h1></main>;
  return <EcommerceStorefront content={parsed.data} context={context} />;
}

function EcommerceStorefront({ content, context }: { content: import("@habesha/contracts").CafeWebsiteContentV3; context: PublicRendererContext }) {
  const [cartState, setCartState] = useState<{ key: string; lines: CartLine[] } | null>(null);
  const [detailQuantity, setDetailQuantity] = useState(1);
  const [addedMessage, setAddedMessage] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortMode, setSortMode] = useState<SortMode>("featured");
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const cartKey = `habesha-store-cart:${content.slug}`;
  const rawPath = context.navigation.path.startsWith(base) ? context.navigation.path.slice(base.length) || "/" : "/";
  const path = rawPath.split(/[?#]/u, 1)[0] || "/";
  const cart = cartState?.key === cartKey ? cartState.lines : null;
  const products = content.productCatalog.products.filter((product) => product.publicationStatus === "published");
  const featured = products.filter((product) => product.featured).slice(0, content.productCatalog.featuredCount);
  const detailSlug = path.match(/^\/products\/([^/]+)$/u)?.[1];
  const detail = detailSlug ? products.find((product) => product.slug === decodeURIComponent(detailSlug)) : undefined;
  const categoryLinks = content.productCatalog.categories.filter((category) => products.some((product) => product.categoryId === category.id));
  const resolveImage = (source: string) => context.media.resolve(source);
  /** A section is hidden only when the owner switched it off; content without the section keeps showing it. */
  const sectionHidden = (type: "about" | "contact") => content.presentation.sections.some((section) => section.type === type && !section.visible);

  useEffect(() => { try { setCartState({ key: cartKey, lines: readCart(window.localStorage.getItem(cartKey)) }); } catch { setCartState({ key: cartKey, lines: [] }); } }, [cartKey]);
  useEffect(() => { if (cartState?.key === cartKey) { try { window.localStorage.setItem(cartKey, JSON.stringify(cartState.lines)); } catch { /* The in-memory cart remains usable if storage is unavailable. */ } } }, [cartState, cartKey]);
  // Category links end in #category-<id>: open the collection showing only that category, or everything without one.
  const requestedCategory = rawPath.match(/#category-([^?#]+)$/u)?.[1];
  useEffect(() => { if (path.startsWith("/products")) setCategoryFilter(requestedCategory && categoryLinks.some((category) => category.id === requestedCategory) ? requestedCategory : "all"); }, [path, requestedCategory]);
  useEffect(() => { setDetailQuantity(1); setAddedMessage(""); }, [detail?.id]);

  const cartCount = (cart ?? []).reduce((sum, line) => sum + line.quantity, 0);
  const canCheckout = Boolean(cart?.length) && (cart ?? []).every((line) => { const product = products.find((entry) => entry.id === line.productId); return Boolean(product && available(product)); });
  const cartSubtotal = useMemo(() => (cart ?? []).reduce((sum, line) => {
    const product = products.find((entry) => entry.id === line.productId);
    return product && available(product) ? sum + Number(product.salePrice ?? product.price) * line.quantity : sum;
  }, 0), [cart, products]);
  const changeCart = (change: (lines: CartLine[]) => CartLine[]) => setCartState((current) => ({ key: cartKey, lines: change(current?.key === cartKey ? current.lines : []) }));
  const addToCart = (product: Product, quantity: number) => {
    if (!available(product) || cart === null) return;
    changeCart((lines) => {
      const existing = lines.find((line) => line.productId === product.id);
      return existing
        ? lines.map((line) => line.productId === product.id ? { ...line, quantity: line.quantity + quantity } : line)
        : [...lines, { productId: product.id, quantity }];
    });
    setAddedMessage(`${product.name} added to your cart.`);
  };
  const updateQuantity = (productId: string, quantity: number) => changeCart((lines) => lines.map((line) => line.productId === productId ? { ...line, quantity: Math.max(1, Math.floor(quantity || 1)) } : line));
  const removeFromCart = (productId: string) => changeCart((lines) => lines.filter((line) => line.productId !== productId));
  const filteredProducts = products.filter((product) => categoryFilter === "all" || product.categoryId === categoryFilter);
  const sortedProducts = [...filteredProducts].sort((left, right) => {
    if (sortMode === "name") return left.name.localeCompare(right.name);
    if (sortMode === "price-low") return Number(left.salePrice ?? left.price) - Number(right.salePrice ?? right.price);
    if (sortMode === "price-high") return Number(right.salePrice ?? right.price) - Number(left.salePrice ?? left.price);
    return Number(right.featured) - Number(left.featured) || left.name.localeCompare(right.name);
  });

  const brand = content.presentation.brandColors;
  const storeStyle = brand ? ({ "--eb-yellow": brand.primary, "--eb-accent": brand.secondary, "--eb-black": brand.text, "--eb-white": brand.background } as CSSProperties) : undefined;
  return <div className="eb-store" style={storeStyle}>
    <div className="eb-announcement">{content.hero.supportingNote?.trim() || "GOOD DESIGN. GOOD FINDS. YOUR KIND OF STORE."}</div>
    <header className="eb-header"><a className="eb-wordmark" href={base}>
      {content.logo?.imageUrl ? <img alt={content.logo.imageAlt ?? content.businessName} src={resolveImage(content.logo.imageUrl)} /> : <span>{content.businessName}</span>}
      <i aria-hidden="true">®</i>
    </a><nav aria-label="Store navigation"><a href={base}>Home</a><a href={`${base}/products`}>Shop all</a>{(content.productCatalog.showInNavigation ? categoryLinks : []).slice(0, 3).map((category) => <a href={`${base}/products#category-${category.id}`} key={category.id}>{category.name}</a>)}<a href={`${base}/#contact`}>Contact</a></nav><a aria-label={`Shopping cart, ${cartCount} items`} className="eb-header-action" href={`${base}/cart`}>Cart <span className="eb-cart-count">{cartCount}</span> <span aria-hidden="true">↗</span></a></header>

    {path === "/order-confirmation" ? <EcommerceOrderConfirmation base={base} content={content} onContinue={() => context.navigation.navigate(`${base}/products`)} state={context.navigation.state} />
      : path === "/checkout" ? cart === null ? <main className="eb-cart-page"><p role="status">Loading your cart…</p></main> : <EcommerceCheckoutPage base={base} cart={cart} content={content} preview={context.mode === "preview"} onSuccess={(order) => { changeCart(() => []); const { publicReference, fulfillment, currency, paymentMethod, paymentInstructions, subtotal, deliveryFee, deliveryFeeConfigured, total, items } = order; context.navigation.navigate(`${base}/order-confirmation`, StoreOrderConfirmationSchema.parse({ publicReference, fulfillment, currency, paymentMethod, paymentInstructions, subtotal, deliveryFee, deliveryFeeConfigured, total, items })); }} products={products} />
      : path === "/cart" ? <main className="eb-cart-page"><div className="eb-catalog-heading"><p className="eb-kicker">YOUR SELECTION / {content.businessName}</p><h1>Your cart<span>.</span></h1><p>Items and current prices from this store.</p></div>{cart === null ? <p role="status">Loading your cart…</p> : cart.length === 0 ? <section className="eb-empty-cart"><span aria-hidden="true">✳</span><h2>Your cart is empty.</h2><p>Find something you love and it will be waiting here.</p><a className="eb-primary-button" href={`${base}/products`}>Continue shopping <span aria-hidden="true">↗</span></a></section> : <div className="eb-cart-layout"><div className="eb-cart-lines">{cart.map((line) => { const product = products.find((entry) => entry.id === line.productId); const canBuy = Boolean(product && available(product)); return <article className={`eb-cart-line ${!canBuy ? "is-unavailable" : ""}`} key={line.productId}>{product?.images[0] && <img alt={product.images[0].alt} src={resolveImage(product.images[0].imageUrl)} />}<div className="eb-cart-line-main"><h2>{product ? <a href={productHref(base, product.slug)}>{product.name}</a> : "Product no longer available"}</h2>{product && <p className="eb-product-category">{canBuy ? (product.availability === "preorder" ? "Pre-order" : "Available") : "No longer available"}</p>}<div className="eb-cart-controls"><label>Quantity <input aria-label={`Quantity for ${product?.name ?? "unavailable product"}`} disabled={!canBuy} min="1" onChange={(event) => updateQuantity(line.productId, Number(event.target.value))} type="number" value={line.quantity} /></label><button className="eb-remove-button" onClick={() => removeFromCart(line.productId)} type="button">Remove</button></div></div><strong className="eb-cart-line-subtotal">{product && canBuy ? price(Number(product.salePrice ?? product.price) * line.quantity) : "Unavailable"}</strong></article>; })}</div><aside className="eb-cart-summary"><p className="eb-kicker">ORDER SUMMARY</p><div><span>Subtotal</span><strong>{price(cartSubtotal)}</strong></div>{!canCheckout && <p>Remove unavailable items before continuing.</p>}<a aria-disabled={!canCheckout || cart === null} className={`eb-primary-button ${!canCheckout || cart === null ? "is-disabled" : ""}`} href={canCheckout && cart !== null ? `${base}/checkout` : undefined}>Continue to checkout <span aria-hidden="true">↗</span></a><a className="eb-text-link" href={`${base}/products`}>Continue shopping</a></aside></div>}</main>
      : detail ? <main className="eb-detail-page"><a className="eb-back-link" href={`${base}/products`}>← Back to the collection</a><div className="eb-detail-grid"><div className="eb-detail-images">{detail.images.length ? detail.images.map((image) => <figure key={image.id}><img alt={image.alt} src={resolveImage(image.imageUrl)} /></figure>) : <div className="eb-product-placeholder eb-detail-placeholder" aria-label={`No image available for ${detail.name}`}>{detail.name.slice(0, 1)}</div>}</div><section className="eb-detail-copy"><p className="eb-kicker">{content.businessName} / PRODUCT {detail.slug.toUpperCase()}</p><h1>{detail.name}</h1><p className="eb-detail-description">{detail.description || detail.shortDescription}</p><div className="eb-detail-price">{detail.salePrice && <del>{price(detail.price)}</del>}<strong>{price(detail.salePrice ?? detail.price)}</strong></div><p className={`eb-availability ${detail.availability}`}>{detail.availability === "unavailable" ? "Currently unavailable" : detail.availability === "preorder" ? "Available for pre-order" : "Available from the store"}</p>{detail.colors.length > 0 && <p className="eb-detail-option"><b>Colors</b><br />{detail.colors.join(" / ")}</p>}{detail.variants.map((variant) => <p className="eb-detail-option" key={variant.id}><b>{variant.name}</b><br />{variant.options.join(" / ")}</p>)}{detail.specifications.length > 0 && <dl className="eb-specs">{detail.specifications.map((specification) => <div key={specification.name}><dt>{specification.name}</dt><dd>{specification.value}</dd></div>)}</dl>}{available(detail) ? <div className="eb-add-controls"><label>Quantity <input aria-label="Quantity" min="1" onChange={(event) => setDetailQuantity(Math.max(1, Math.floor(Number(event.target.value) || 1)))} type="number" value={detailQuantity} /></label><button className="eb-primary-button" disabled={cart === null} onClick={() => addToCart(detail, detailQuantity)} type="button">Add to cart <span aria-hidden="true">↗</span></button></div> : <button className="eb-primary-button" disabled type="button">Currently unavailable</button>}<p aria-live="polite" className="eb-cart-feedback">{addedMessage}</p></section></div></main>
      : path.startsWith("/products") ? <main className="eb-catalog-page"><div className="eb-catalog-heading"><p className="eb-kicker">THE FULL LINEUP / {content.businessName}</p><h1>{content.productCatalog.title}</h1><p>{content.productCatalog.description}</p></div><div className="eb-catalog-tools"><label>Category <select onChange={(event) => setCategoryFilter(event.target.value)} value={categoryFilter}><option value="all">All categories</option>{categoryLinks.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><label>Sort by <select onChange={(event) => setSortMode(event.target.value as SortMode)} value={sortMode}><option value="featured">Featured</option><option value="name">Name</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select></label></div>{categoryLinks.length > 0 && <nav aria-label="Product categories" className="eb-category-nav">{categoryLinks.map((category) => <a aria-current={categoryFilter === category.id ? "true" : undefined} href={`${base}/products#category-${category.id}`} id={`category-${category.id}`} key={category.id} onClick={() => setCategoryFilter(category.id)}>{category.name}<span>{products.filter((product) => product.categoryId === category.id).length.toString().padStart(2, "0")}</span></a>)}</nav>}{sortedProducts.length > 0 ? <div className="eb-product-grid">{sortedProducts.map((product) => <ProductCard base={base} key={product.id} product={product} resolveImage={resolveImage} />)}</div> : <div className="eb-empty-catalog"><span aria-hidden="true">✳</span><h2>{products.length ? "No products in this category." : "The first drop is on its way."}</h2><p>{products.length ? "Choose another category to see more from this store." : `New products from ${content.businessName} will appear here.`}</p>{products.length > 0 && <button className="eb-text-link" onClick={() => setCategoryFilter("all")} type="button">Show all products</button>}</div>}</main> : <main>
      <section className="eb-hero" id="eb-hero"><div className="eb-hero-copy"><p className="eb-kicker">A GOOD PLACE TO FIND YOUR NEXT FAVORITE</p><h1>{content.hero.title}</h1><p className="eb-hero-text">{content.hero.description || content.description}</p><div className="eb-hero-actions"><a className="eb-primary-button" href={`${base}/products`}>{content.hero.primaryActionLabel?.trim() || "Shop the collection"} <span aria-hidden="true">↗</span></a>{!sectionHidden("about") && content.about?.story && <a className="eb-text-link" href={`${base}/#about`}>{content.hero.secondaryActionLabel?.trim() || `Get to know ${content.businessName}`}</a>}</div><div className="eb-hero-index"><b>01</b><span>Selected goods / Updated by the store</span></div></div><div className="eb-hero-art" aria-label={content.hero.imageAlt ?? "Storefront feature image"} role={content.hero.imageUrl ? undefined : "img"}>{content.hero.imageUrl ? <img alt={content.hero.imageAlt ?? ""} src={resolveImage(content.hero.imageUrl)} /> : <><span className="eb-art-stamp">{content.businessName}</span><span className="eb-art-star" aria-hidden="true">✳</span><span className="eb-art-caption">GOOD<br />STUFF<br />ONLY.</span></>}</div><span aria-hidden="true" className="eb-hero-side-note">INDEPENDENT / ORIGINAL / EVERYDAY</span></section>
      <div className="eb-marquee" aria-hidden="true"><div>FIND YOUR THING <b>✳</b> BUY LESS, LOVE MORE <b>✳</b> MADE FOR REAL LIFE <b>✳</b> FIND YOUR THING <b>✳</b> BUY LESS, LOVE MORE <b>✳</b></div></div>
      {content.productCatalog.showInNavigation && categoryLinks.length > 0 && <section className="eb-category-section" id="eb-categories"><div className="eb-section-heading"><p className="eb-kicker">PICK A DIRECTION</p><h2>Browse by category<span>.</span></h2></div><div className="eb-category-grid">{categoryLinks.map((category, index) => <a className={`eb-category-tile eb-category-tile-${index % 3}`} href={`${base}/products#category-${category.id}`} key={category.id}><span>0{index + 1}</span><strong>{category.name}</strong><i aria-hidden="true">↗</i></a>)}</div></section>}
      {content.productCatalog.showFeaturedOnHome && <section className="eb-featured-section" id="eb-featured"><div className="eb-section-heading eb-featured-heading"><div><p className="eb-kicker">FRESH FROM THE STORE</p><h2>{content.productCatalog.title}<span>.</span></h2></div><a className="eb-text-link" href={`${base}/products`}>See every product ↗</a></div>{featured.length > 0 ? <div className="eb-product-grid">{featured.map((product) => <ProductCard base={base} key={product.id} product={product} resolveImage={resolveImage} />)}</div> : <div className="eb-empty-featured"><p>{products.length ? `Products picked by ${content.businessName} will show up here.` : `New products from ${content.businessName} will appear here.`}</p><a href={`${base}/products`}>View the full collection ↗</a></div>}</section>}
      <section className="eb-promo"><div><p className="eb-kicker">YOUR STORE, YOUR WAY</p><h2>Useful things.<br /><span>Unusual point of view.</span></h2></div><a className="eb-promo-arrow" href={`${base}/products`} aria-label="Explore all products">↗</a></section>
      {!sectionHidden("about") && content.about?.story && <section className="eb-about" id="about"><p className="eb-kicker">A NOTE FROM THE STORE</p><h2>{content.about.title}</h2><p>{content.about.story}</p></section>}
      {!sectionHidden("contact") && <section className="eb-contact" id="contact"><p className="eb-kicker">SAY HELLO / ASK A QUESTION</p><h2>Talk to a real person.</h2><div>{content.contact?.phone && <a href={`tel:${content.contact.phone}`}>{content.contact.phone}</a>}{content.contact?.email && <a href={`mailto:${content.contact.email}`}>{content.contact.email}</a>}{content.contact?.address?.locality && <span>{content.contact.address.locality}{content.contact.address.region ? `, ${content.contact.address.region}` : ""}</span>}</div></section>}
    </main>}
    <footer className="eb-footer"><a className="eb-footer-brand" href={base}>{content.businessName}<span>®</span></a><p>{content.description}</p><nav aria-label="Footer navigation"><a href={base}>Home</a><a href={`${base}/products`}>Products</a><a href={`${base}/cart`}>Cart ({cartCount})</a><a href={`${base}/#contact`}>Contact</a></nav><small>© {new Date().getFullYear()} {content.businessName}. All rights reserved.</small></footer>
  </div>;
}

export function EcommerceBrutalistCafeAdapter({ content, routePath = "/", mediaBasePath }: { content: CafeWebsiteAnyContent; routePath?: string; mediaBasePath?: string }) {
  const ecommerceContent = CafeWebsiteContentV3Schema.parse(content);
  const template = {
    id: "ecommerce-brutalist", category: "e-commerce", displayName: "Brutalist Supply", description: "A neo-brutalist storefront.", source: { kind: "builtin" }, rendererKey: "ecommerce-brutalist", contentCompatibility: { family: "cafe", version: "3" }, defaultContent: content,
    defaultDesign: { palette: { primary: "#F5E900", accent: "#111111", background: "#FFFFFF", surface: "#FFFFFF", text: "#111111", mutedText: "#444444", border: "#111111" }, typography: { headingFont: "Space Grotesk", bodyFont: "DM Sans" }, rendererOptions: { treatment: "neo-brutalist" } },
    capabilities: { modules: ["products"], sections: ["hero", "products"] },
  } as unknown as PublicRendererContext["template"];
  return <EcommerceBrutalistRenderer context={{ template, content: ecommerceContent, designConfiguration: template.defaultDesign, mode: "preview", media: { basePath: mediaBasePath, resolve: (source) => typeof source === "string" ? source.startsWith("/media/") && mediaBasePath ? `${mediaBasePath}/${source.slice(7)}` : source : source.url }, navigation: { path: routePath, navigate: () => undefined }, actions: {} }} />;
}
