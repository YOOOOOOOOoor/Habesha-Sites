import { useState, type ReactNode } from "react";
import type { CafeWebsiteContentV3, Product } from "@habesha/contracts";
import { RatingSummary, usePublicProductRating } from "@/features/customer/PublicRatingSummaries";

function money(value: string, currency: string) {
  try { return new Intl.NumberFormat("en", { style: "currency", currency }).format(Number(value)); }
  catch { return `${value} ${currency}`; }
}

export function ProductCard({ product, currency, basePath }: { product: Product; currency: string; basePath: string }) {
  const image = product.images[0];
  const rating = usePublicProductRating(product.id);
  return <article className="product-card"><a href={`${basePath}/products/${encodeURIComponent(product.slug)}`} className="product-card-link">
    {image && <img className="product-card-image" src={image.imageUrl} alt={image.alt} loading="lazy" />}
    <div className="product-card-content"><div className="product-badges">{product.featured && <span>Featured</span>}{product.salePrice && <span>Sale</span>}{Date.now() - Date.parse(product.createdAt) < 30 * 86400000 && <span>New</span>}</div>
      <h2>{product.name}</h2><p>{product.shortDescription}</p><RatingSummary summary={rating} /><strong>{money(product.salePrice ?? product.price, currency)}</strong>
      <span className={`product-availability product-availability--${product.availability}`}>{product.availability === "available" ? "Available" : product.availability === "preorder" ? "Preorder" : "Currently unavailable"}</span>
    </div></a></article>;
}

export function FeaturedProducts({ content, basePath }: { content: CafeWebsiteContentV3; basePath: string }) {
  const products = content.productCatalog.products.filter((product) => product.publicationStatus === "published" && product.featured).slice(0, content.productCatalog.featuredCount);
  if (!content.productCatalog.showFeaturedOnHome || products.length === 0) return null;
  return <section className="product-featured-home"><div className="product-featured-heading"><p className="cafe-eyebrow">Featured</p><h2>Featured products</h2><a href={`${basePath}/products`}>View all products</a></div><div className="product-grid">{products.map((product) => <ProductCard key={product.id} product={product} currency={content.productCatalog.currency} basePath={basePath} />)}</div></section>;
}

export function ProductPublicPage({ content, path, basePath, publicReviews, previewReviews }: { content: CafeWebsiteContentV3; path: string; basePath: string; publicReviews?: ReactNode; previewReviews?: ReactNode }) {
  const catalog = content.productCatalog;
  const published = catalog.products.filter((product) => product.publicationStatus === "published");
  const parsedPath = new URL(path, "https://habesha.invalid");
  const rawProductSlug = parsedPath.pathname.match(/^\/products\/([^/]+)\/?$/u)?.[1];
  let productSlug: string | undefined;
  try { productSlug = rawProductSlug ? decodeURIComponent(rawProductSlug) : undefined; } catch { productSlug = undefined; }
  const selectedProduct = productSlug ? published.find((product) => product.slug === productSlug) : undefined;
  const [activeImage, setActiveImage] = useState(0);
  const query = parsedPath.searchParams;
  const search = (query.get("q") ?? "").trim().toLocaleLowerCase();
  const category = query.get("category") ?? "";
  const color = query.get("color") ?? "";
  const availability = query.get("availability") ?? "all";
  const min = Number(query.get("min") ?? ""); const max = Number(query.get("max") ?? "");
  const sort = query.get("sort") ?? "featured"; const page = Math.max(1, Number(query.get("page") ?? 1) || 1);
  const filtered = published.filter((product) => {
    const amount = Number(product.salePrice ?? product.price);
    return (!search || `${product.name} ${product.shortDescription} ${product.description}`.toLocaleLowerCase().includes(search))
      && (!category || product.categoryId === category) && (!color || product.colors.includes(color))
      && (availability === "all" || product.availability === availability)
      && (!Number.isFinite(min) || query.has("min") === false || amount >= min)
      && (!Number.isFinite(max) || query.has("max") === false || amount <= max);
  });
  filtered.sort((a, b) => sort === "price-asc" ? Number(a.salePrice ?? a.price) - Number(b.salePrice ?? b.price)
    : sort === "price-desc" ? Number(b.salePrice ?? b.price) - Number(a.salePrice ?? a.price)
      : sort === "name" ? a.name.localeCompare(b.name) : sort === "newest" ? b.createdAt.localeCompare(a.createdAt)
        : Number(b.featured) - Number(a.featured) || b.createdAt.localeCompare(a.createdAt));
  const pageSize = 12; const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize)); const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  const allColors = [...new Set(published.flatMap((product) => product.colors))].sort();

  if (productSlug) {
    if (!selectedProduct) return <main className="product-page"><a href={`${basePath}/products`}>← All products</a><h1>Product not found</h1><p>This product is unavailable.</p></main>;
    const related = published.filter((item) => item.id !== selectedProduct.id && item.availability !== "unavailable" && selectedProduct.categoryId && item.categoryId === selectedProduct.categoryId).slice(0, 4);
    const whatsappNumber = catalog.whatsappNumber?.replace(/\D/gu, "");
    const inquiry = whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello, I’m interested in ${selectedProduct.name}.`)}` : undefined;
    return <main className="product-page product-detail"><nav className="product-breadcrumbs" aria-label="Breadcrumb"><a href={basePath}>Home</a><span> / </span><a href={`${basePath}/products`}>Products</a><span> / </span><span>{selectedProduct.name}</span></nav>
      <div className="product-detail-layout"><section className="product-detail-gallery"><img className="product-detail-image" src={selectedProduct.images[activeImage]?.imageUrl ?? selectedProduct.images[0]?.imageUrl} alt={selectedProduct.images[activeImage]?.alt ?? selectedProduct.name} />
        {selectedProduct.images.length > 1 && <div className="product-thumbnails">{selectedProduct.images.map((image, index) => <button key={image.id} aria-label={`Show product image ${index + 1}`} aria-pressed={activeImage === index} onClick={() => setActiveImage(index)}><img src={image.imageUrl} alt={image.alt} /></button>)}</div>}</section>
        <div className="product-detail-copy"><p className="cafe-eyebrow">{catalog.categories.find((entry) => entry.id === selectedProduct.categoryId)?.name ?? "Collection"}</p><h1>{selectedProduct.name}</h1><p className="product-detail-price">{selectedProduct.salePrice && <del>{money(selectedProduct.price, catalog.currency)}</del>} {money(selectedProduct.salePrice ?? selectedProduct.price, catalog.currency)}</p>
          <p>{selectedProduct.description}</p><p className={`product-availability product-availability--${selectedProduct.availability}`}>{selectedProduct.availability === "available" ? "Available" : selectedProduct.availability === "preorder" ? "Available for preorder" : "Currently unavailable"}</p>
          {selectedProduct.colors.length > 0 && <p><strong>Colors: </strong>{selectedProduct.colors.join(", ")}</p>}{selectedProduct.variants.map((variant) => <p key={variant.id}><strong>{variant.name}: </strong>{variant.options.join(", ")}</p>)}
          {selectedProduct.specifications.length > 0 && <dl className="product-specifications">{selectedProduct.specifications.map((spec) => <div key={spec.name}><dt>{spec.name}</dt><dd>{spec.value}</dd></div>)}</dl>}
          {inquiry && <a className="product-inquiry" href={inquiry} target="_blank" rel="noopener noreferrer">Ask about this product on WhatsApp</a>}
        </div></div>
      {publicReviews ?? previewReviews}
      {related.length > 0 && <section className="product-related"><h2>You may also like</h2><div className="product-grid">{related.map((item) => <ProductCard key={item.id} product={item} currency={catalog.currency} basePath={basePath} />)}</div></section>}
    </main>;
  }

  return <main className="product-page"><header className="product-catalog-heading"><p className="cafe-eyebrow">{content.businessName}</p><h1>{catalog.title}</h1>{catalog.description && <p>{catalog.description}</p>}</header>
    {published.length === 0 ? <section className="product-empty"><h2>Our collection is coming soon</h2><p>Check back later to explore the products from {content.businessName}.</p></section> : <>
      <form className="product-filters" action={`${basePath}/products`} method="get"><label>Search products<input name="q" type="search" defaultValue={query.get("q") ?? ""} placeholder="Search the collection" /></label>
        {catalog.categories.length > 0 && <label>Category<select name="category" defaultValue={category}><option value="">All categories</option>{catalog.categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}
        {allColors.length > 0 && <label>Color<select name="color" defaultValue={color}><option value="">All colors</option>{allColors.map((item) => <option value={item} key={item}>{item}</option>)}</select></label>}
        <label>Minimum price<input name="min" type="number" min="0" step="0.01" defaultValue={query.get("min") ?? ""} /></label><label>Maximum price<input name="max" type="number" min="0" step="0.01" defaultValue={query.get("max") ?? ""} /></label>
        <label>Availability<select name="availability" defaultValue={availability}><option value="all">All</option><option value="available">Available</option><option value="unavailable">Unavailable</option><option value="preorder">Preorder</option></select></label>
        <label>Sort by<select name="sort" defaultValue={sort}><option value="featured">Featured</option><option value="newest">Newest</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">Name</option></select></label><button type="submit">Apply filters</button><a href={`${basePath}/products`}>Clear all</a></form>
      <p className="product-result-count">{filtered.length} {filtered.length === 1 ? "product" : "products"}</p>
      {visible.length > 0 ? <div className="product-grid">{visible.map((product) => <ProductCard key={product.id} product={product} currency={catalog.currency} basePath={basePath} />)}</div> : <section className="product-empty"><h2>No products match these filters</h2><p>Try changing or clearing one or more filters.</p><a href={`${basePath}/products`}>Clear filters</a></section>}
      {pageCount > 1 && <nav className="product-pagination" aria-label="Product pages">{page > 1 && <a href={`?${new URLSearchParams([...query.entries()].filter(([key]) => key !== "page").concat([["page", String(page - 1)]]))}`}>Previous</a>}<span>Page {page} of {pageCount}</span>{page < pageCount && <a href={`?${new URLSearchParams([...query.entries()].filter(([key]) => key !== "page").concat([["page", String(page + 1)]]))}`}>Next</a>}</nav>}
      {previewReviews}
    </>}</main>;
}
