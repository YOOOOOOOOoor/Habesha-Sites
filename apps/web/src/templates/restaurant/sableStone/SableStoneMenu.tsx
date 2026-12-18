import { useEffect, useRef, useState, type MouseEvent } from "react";
import { MenuItemRating, menuItemPath } from "../restaurantShared";
import { SiteLink, formatMenuPrice, type MenuEntry, type SableStoneKit } from "./sableStoneKit";

export function plural(kit: SableStoneKit, count: number, key: string, singular: string, many: string): string {
  return `${count} ${count === 1 ? kit.text(`${key}.one`, singular) : kit.text(`${key}.other`, many)}`;
}

/** Larger menu card: circular plate, name, three-line description, price and rating; the whole card links to the dish. */
export function MenuDishCard({ kit, entry }: { kit: SableStoneKit; entry: MenuEntry }) {
  const { category, item } = entry;
  return <SiteLink kit={kit} to={menuItemPath(category.id, item.id)} className="ss-menu-card">
    {item.image?.url
      ? <span className="ss-plate ss-menu-card-plate">{kit.image(item.image.url, { alt: item.image.alt ?? "" })}</span>
      : <span className="ss-plate ss-plate--type ss-patterned ss-menu-card-plate" aria-hidden="true"><span>✳</span></span>}
    <span className="ss-menu-card-body">
      <h3 className="ss-menu-card-name">{item.name}</h3>
      {item.description && <p className="ss-menu-card-description">{item.description}</p>}
      <span className="ss-dish-meta"><b className="ss-price">{formatMenuPrice(item.price, kit.text("menu.priceFallback", "Market"))}</b><MenuItemRating categoryId={category.id} itemId={item.id} compact /></span>
    </span>
  </SiteLink>;
}

function initialHash(kit: SableStoneKit): string {
  try { return decodeURIComponent(new URL(kit.runtime.context.navigation.path, "https://habesha.invalid").hash.slice(1)); }
  catch { return ""; }
}

export function SableStoneMenu({ kit }: { kit: SableStoneKit }) {
  const categories = kit.menu?.categories ?? [];
  const dishCount = categories.reduce((total, category) => total + category.items.length, 0);
  const [active, setActive] = useState(categories[0]?.id ?? "");
  const chipBarRef = useRef<HTMLElement>(null);
  const hash = initialHash(kit);

  const reducedMotion = () => Boolean(chipBarRef.current?.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) || kit.content.settings?.disableAnimations === true;

  // Deep links (/menu#<categoryId>), including the dish breadcrumb, land on their section.
  useEffect(() => {
    if (!hash) return;
    const target = chipBarRef.current?.ownerDocument.getElementById(hash);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    setActive(hash);
  }, [hash]);

  // The active chip follows the section in view.
  useEffect(() => {
    const view = chipBarRef.current?.ownerDocument.defaultView;
    if (!view || !("IntersectionObserver" in view) || !categories.length) return;
    const sections = categories.map((category) => view.document.getElementById(category.id)).filter((element): element is HTMLElement => Boolean(element));
    const observer = new view.IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActive(visible.target.id);
    }, { rootMargin: "-30% 0px -60% 0px" });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [categories]);

  // Keep the active chip visible inside the horizontally scrolling bar.
  useEffect(() => {
    const bar = chipBarRef.current;
    const chip = bar?.querySelector<HTMLElement>(`[data-chip="${CSS.escape(active)}"]`);
    if (!bar || !chip) return;
    bar.scrollTo({ left: chip.offsetLeft - bar.clientWidth / 2 + chip.offsetWidth / 2, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [active]);

  const jump = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.currentTarget.ownerDocument.getElementById(id);
    if (!target) return;
    event.preventDefault();
    setActive(id);
    target.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  };

  return <main className="ss-menu" id="main-content">
    <section className="ss-menu-hero ss-patterned" aria-labelledby="ss-menu-title">
      <div className="ss-wrap">
        <p className="ss-hand">{kit.text("menu.intro", "From our kitchen")}</p>
        <h1 id="ss-menu-title">{categories.length ? kit.text("menu.title", "A menu with room to wander.") : kit.text("menu.empty.title", "The menu is taking shape.")}</h1>
        <p className="ss-menu-hero-text">{kit.text("menu.description", "Seasonal ingredients, thoughtful technique, and a little space for the unexpected.")}</p>
        {categories.length > 0 && <p className="ss-menu-counts">{plural(kit, categories.length, "menu.count.sections", "section", "sections")} <span aria-hidden="true">·</span> {plural(kit, dishCount, "menu.count.dishes", "dish", "dishes")}</p>}
      </div>
    </section>
    {categories.length > 0 ? <>
      <nav ref={chipBarRef} className="ss-chipbar" aria-label={kit.text("menu.sections.label", "Menu sections")}>
        <div className="ss-chipbar-track">
          {categories.map((category) => <a key={category.id} data-chip={category.id} className="ss-chip" href={kit.href(`/menu#${encodeURIComponent(category.id)}`)} aria-current={active === category.id ? "true" : undefined} onClick={(event) => jump(event, category.id)}>{category.name}</a>)}
        </div>
      </nav>
      {categories.map((category, index) => <section key={category.id} id={category.id} className={`ss-menu-section${index % 2 ? " ss-menu-section--alt" : ""}`} aria-labelledby={`ss-menu-section-${index}`}>
        <div className="ss-wrap">
          <header className="ss-menu-section-head">
            <span className="ss-menu-section-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <div>
              <h2 id={`ss-menu-section-${index}`}>{category.name}</h2>
              {category.description && <p>{category.description}</p>}
            </div>
            <span className="ss-menu-section-count">{plural(kit, category.items.length, "menu.count.dishes", "dish", "dishes")}</span>
          </header>
          {category.items.length
            ? <div className="ss-menu-grid">{category.items.map((item) => <MenuDishCard key={item.id} kit={kit} entry={{ category, item }} />)}</div>
            : <p className="ss-empty">{kit.text("menu.category.empty", "Dishes for this section are coming soon.")}</p>}
        </div>
      </section>)}
    </> : <section className="ss-menu-empty"><div className="ss-wrap"><span className="ss-plate ss-plate--type ss-patterned" aria-hidden="true"><span>✳</span></span><p>{kit.text("menu.empty", "Our current menu will be here soon.")}</p></div></section>}
    <p className="ss-wrap ss-menu-note">{kit.text("menu.note", "Please share any allergies with our team. Our menu changes with the season.")}</p>
  </main>;
}
