import type { CafeWebsiteAnyContent } from "@habesha/contracts";
import { createMenuItemRouteKey } from "@habesha/contracts";

type Menu = NonNullable<CafeWebsiteAnyContent["menu"]>;
type MenuItem = Menu["categories"][number]["items"][number];

function FeaturedMenuCard({ item, category, itemPath, mediaBasePath }: { item: MenuItem; category: string; itemPath?: string; mediaBasePath?: string }) {
  const imageUrl = item.imageUrl?.startsWith("/media/") && mediaBasePath ? `${mediaBasePath}${item.imageUrl.slice("/media".length)}` : item.imageUrl;
  const price = new Intl.NumberFormat("en", { style: "currency", currency: item.price.currency }).format(item.price.amount);
  const cardContent = <div className="cafe-featured-menu-card-content">
      <div className="cafe-featured-menu-image-wrap">
        {imageUrl ? <><img className="cafe-featured-menu-image" src={imageUrl} alt={item.imageAlt ?? ""} loading="lazy" onError={(event) => { event.currentTarget.hidden = true; const fallback = event.currentTarget.nextElementSibling; if (fallback instanceof HTMLElement) fallback.hidden = false; }} /><div className="cafe-featured-menu-image-fallback" role="img" aria-label="No image available" hidden><span aria-hidden="true">✳</span></div></> : <div className="cafe-featured-menu-image-fallback" role="img" aria-label="No image available"><span aria-hidden="true">✳</span></div>}
        <span className="cafe-featured-menu-badge">Featured</span>
      </div>
      <div className="cafe-featured-menu-card-copy"><p className="cafe-featured-menu-category">{category}</p><div className="cafe-featured-menu-title"><h3>{item.name}</h3><span>{price}</span></div>{item.description?.trim() && <p className="cafe-featured-menu-description">{item.description}</p>}</div>
    </div>;
  return <article className="cafe-featured-menu-card">{itemPath ? <a className="cafe-featured-menu-card-link" href={itemPath} aria-label={`View ${item.name}`}>{cardContent}</a> : cardContent}</article>;
}

export function FeaturedMenuItems({ menu, settings, basePath, mediaBasePath }: { menu?: Menu; settings: NonNullable<CafeWebsiteAnyContent["featuredMenu"]>; basePath: string; mediaBasePath?: string }) {
  const allItems = menu?.categories.flatMap((category) => category.items.map((item) => ({ categoryId: category.id, categoryName: category.name, item }))) ?? [];
  const featuredItems = allItems.filter(({ item }) => item.featured);
  const items = featuredItems.map(({ item, categoryId, categoryName }) => ({
    item,
    categoryName,
    itemPath: `${basePath}/menu/${createMenuItemRouteKey(categoryId, item.id)}`,
    key: `${categoryId}:${item.id}`,
  }));
  if (!settings.enabled || !items.length) return null;
  return <section className="cafe-section cafe-featured-menu" aria-labelledby="featured-menu-title">
    <div className="cafe-section-heading"><p className="cafe-eyebrow">From our menu</p><h2 id="featured-menu-title">{settings.title}</h2>{settings.intro?.trim() && <p>{settings.intro}</p>}</div>
    <div className="cafe-featured-menu-grid">{items.map(({ item, categoryName, itemPath, key }) => <FeaturedMenuCard key={key} item={item} category={categoryName} itemPath={itemPath} mediaBasePath={mediaBasePath} />)}</div>
    <div className="cafe-featured-menu-action"><a className="cafe-button cafe-button--dark" href={`${basePath}/menu`}>View full menu</a></div>
  </section>;
}
