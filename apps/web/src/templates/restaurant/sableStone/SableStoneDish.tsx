import { PublicEngagement, PublicReviewsPreview } from "@/features/customer/PublicEngagement";
import { MenuItemRating, decodeMenuRoute } from "../restaurantShared";
import { SiteLink, allMenuEntries, formatMenuPrice, type MenuEntry, type SableStoneKit } from "./sableStoneKit";
import { MenuDishCard } from "./SableStoneMenu";

/** Up to three other dishes: the same category first, then the rest of the menu in order. */
export function relatedDishes(kit: SableStoneKit, current: MenuEntry, limit = 3): MenuEntry[] {
  const others = allMenuEntries(kit).filter((entry) => !(entry.category.id === current.category.id && entry.item.id === current.item.id));
  return [...others.filter((entry) => entry.category.id === current.category.id), ...others.filter((entry) => entry.category.id !== current.category.id)].slice(0, limit);
}

export function SableStoneDish({ kit }: { kit: SableStoneKit }) {
  const menuItem = decodeMenuRoute(kit.path, kit.menu);
  if (!menuItem) return <main className="ss-dish-missing" id="main-content">
    <div className="ss-wrap">
      <span className="ss-plate ss-plate--type ss-patterned" aria-hidden="true"><span>✳</span></span>
      <h1>{kit.text("menu.item.missing", "That dish has left the menu.")}</h1>
      <SiteLink kit={kit} to="/menu" className="ss-pill ss-pill--primary">{kit.text("menu.item.missingLink", "See the current menu")} <span aria-hidden="true">→</span></SiteLink>
    </div>
  </main>;

  const { category, item } = menuItem;
  const related = relatedDishes(kit, menuItem);
  const allSameCategory = related.length > 0 && related.every((entry) => entry.category.id === category.id);
  return <main className="ss-dish" id="main-content">
    <div className="ss-wrap ss-dish-nav">
      <nav aria-label={kit.text("menu.item.breadcrumb", "Breadcrumb")}>
        <ol className="ss-crumbs">
          <li><SiteLink kit={kit} to="/menu">{kit.pages.find((page) => page.path === "/menu")?.label ?? kit.text("menu.item.menuLabel", "The Menu")}</SiteLink></li>
          <li><SiteLink kit={kit} to={`/menu#${encodeURIComponent(category.id)}`}>{category.name}</SiteLink></li>
          <li aria-current="page">{item.name}</li>
        </ol>
      </nav>
      <SiteLink kit={kit} to="/menu" className="ss-link ss-back-link"><span aria-hidden="true">←</span> {kit.text("menu.item.back", "Back to the menu")}</SiteLink>
    </div>

    <section className="ss-dish-hero" aria-labelledby="ss-dish-title">
      <div className="ss-dish-visual ss-patterned">
        {item.image?.url
          ? <span className="ss-plate ss-dish-hero-plate">{kit.image(item.image.url, { alt: item.image.alt ?? "", priority: true })}</span>
          : <span className="ss-plate ss-plate--type ss-dish-hero-plate" aria-hidden="true"><span>✳</span></span>}
      </div>
      <div className="ss-dish-info">
        <p className="ss-eyebrow ss-dish-category">{category.name}</p>
        <h1 id="ss-dish-title">{item.name}</h1>
        {item.description && <p className="ss-dish-text">{item.description}</p>}
        <p className="ss-dish-price">{formatMenuPrice(item.price, kit.text("menu.item.priceFallback", "Market price"))}</p>
        <MenuItemRating categoryId={category.id} itemId={item.id} />
        {/* Menu items have no dietary or tag field in the content schema, so no dietary tags are shown; the allergy note covers it. */}
        <p className="ss-dish-allergy">{kit.text("menu.allergy", "Please let us know about allergies or dietary needs.")}</p>
      </div>
    </section>

    <section className="ss-dish-reviews" aria-labelledby="ss-dish-reviews-title">
      <div className="ss-wrap">
        <p className="ss-hand">{kit.text("menu.item.reviewsKicker", "Tried it?")}</p>
        <h2 id="ss-dish-reviews-title">{kit.text("menu.item.reviewsTitle", "How was it?")}</h2>
        <div className="ss-review-slot">
          {/* The gallery preview has no published site to fetch reviews from, so it shows the established preview state. */}
          {kit.isPreview
            ? <PublicReviewsPreview businessName={kit.content.identity.name} />
            : <PublicEngagement slug={kit.runtime.slug} path={kit.path} menuCategoryId={category.id} menuItemId={item.id} itemName={item.name} />}
        </div>
      </div>
    </section>

    {related.length > 0 && <section className="ss-dish-more" aria-labelledby="ss-dish-more-title">
      <div className="ss-wrap">
        <div className="ss-section-head">
          <h2 id="ss-dish-more-title">{allSameCategory ? kit.text("menu.item.more", "More from {category}").replaceAll("{category}", category.name) : kit.text("menu.item.moreOther", "Also on the menu")}</h2>
          <SiteLink kit={kit} to="/menu" className="ss-link">{kit.text("home.featured.link", "View the full menu")} <span aria-hidden="true">→</span></SiteLink>
        </div>
        <div className="ss-menu-grid">{related.map((entry) => <MenuDishCard key={`${entry.category.id}/${entry.item.id}`} kit={kit} entry={entry} />)}</div>
      </div>
    </section>}
  </main>;
}
