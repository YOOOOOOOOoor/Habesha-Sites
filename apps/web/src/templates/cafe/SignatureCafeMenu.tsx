import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createMenuItemRouteKey } from "@habesha/contracts";
import { RatingSummary, usePublicRatingSummaryState, type PublicRatingSummary } from "@/features/customer/PublicRatingSummaries";
import { BuiltInCafeReveal } from "./BuiltInCafeChrome";
import { filterCafeMenuItems, type MenuFilterCriteria, type MenuRatingFilter } from "./menuRatingFilter";
import { formatPrice } from "./referenceModel";
import { SignatureImage, SignatureLayout, signatureMediaResolver, signatureModel, type SignatureContent, type SignatureNavLink } from "./SignatureCafeChrome";
import "./signatureCafeMenu.css";

type Category = NonNullable<SignatureContent["menu"]>["categories"][number];
type Item = Category["items"][number];
type Entry = { key: string; category: Category; item: Item; name: string; description: string; categoryId: string; price: number };
type Shared = { content: SignatureContent; navigation: SignatureNavLink[]; mediaBasePath?: string; previewWindow?: Window; brandStyle?: CSSProperties };

const letter = (index: number) => String.fromCharCode(65 + (index % 26));
const pad = (index: number) => String(index + 1).padStart(2, "0");
const typeLabel = (category: Category) => category.type === "drinks" ? "Drinks" : category.type === "food" ? "Food" : undefined;
const priceOf = (item: Item) => formatPrice(item.price.amount, item.price.currency);
const itemPath = (base: string, categoryId: string, itemId: string) => `${base}/menu/${createMenuItemRouteKey(categoryId, itemId)}`;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The menu search and Refine filters, without React: every dish as a searchable entry, whether any
 * filter is active, the matching dishes, and the matches grouped by category in menu order.
 */
export function signatureMenuResults(categories: Category[], criteria: Omit<MenuFilterCriteria, "categoryId">, ratingFor: (key: string) => PublicRatingSummary | undefined = () => undefined) {
  const entries: Entry[] = categories.flatMap((category) => category.items.map((item) => ({ key: `${category.id}/${item.id}`, category, item, name: item.name, description: item.description ?? "", categoryId: category.id, price: item.price.amount })));
  const filtering = Boolean(criteria.search?.trim() || criteria.minimumPrice?.trim() || criteria.maximumPrice?.trim() || criteria.rating);
  const results = filterCafeMenuItems(entries, criteria, (entry) => ratingFor(entry.key));
  const groups = categories.map((category) => ({ category, entries: results.filter((entry) => entry.categoryId === category.id) }));
  return { entries, filtering, results, groups };
}

/**
 * Up to two photographs for a spread: house favourites with a photo first, then any other dish with a photo.
 * The dish already on the cover is used again only when the category has no other photograph.
 */
function featuresOf(category: Category, coverId?: string) {
  const withImage = category.items.filter((item) => item.imageUrl);
  const ordered = [...withImage.filter((item) => item.featured), ...withImage.filter((item) => !item.featured)];
  const fresh = ordered.filter((item) => item.id !== coverId);
  return (fresh.length ? fresh : ordered).slice(0, 2);
}

function reducedMotion(view: Window | null | undefined, disabled?: boolean) {
  return Boolean(disabled || view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** One dish in a listing: the name and price on one line, the house-favourite tag, the description and its rating. */
function DishEntry({ entry, base, rating }: { entry: Entry; base: string; rating: ReturnType<typeof usePublicRatingSummaryState> }) {
  const { item, category } = entry;
  // Only dishes that have been rated show a rating line; an unrated or unavailable rating stays quiet in the listing.
  const summary = rating.menuItems.get(`${category.id}/${item.id}`);
  return <li className="sg-mn-entry">
    <a className="sg-mn-entry-link" href={itemPath(base, category.id, item.id)}>
      <span className="sg-mn-entry-name">{item.name}</span>
      <span className="sg-mn-entry-price">{priceOf(item)}</span>
    </a>
    {item.featured && <span className="sg-mn-tag">House favourite</span>}
    {item.description?.trim() && <p className="sg-mn-entry-desc">{item.description}</p>}
    {summary && <p className="sg-mn-entry-rating"><RatingSummary summary={summary} /></p>}
  </li>;
}

/**
 * Signature full menu, "The Menu": the café's menu as an opened publication. A masthead with the menu
 * title, sticky contents, quiet search and refine controls, then one spread per category. Every dish
 * is listed; photographs only come from the dishes themselves.
 */
export function SignatureCafeMenu({ content, navigation, mediaBasePath, previewWindow, brandStyle, routePath, missingItem = false }: Shared & { routePath: string; missingItem?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const refineButtonRef = useRef<HTMLButtonElement>(null);
  const model = signatureModel(content, navigation);
  const { base, categories, contactRenders } = model;
  const resolve = signatureMediaResolver(mediaBasePath);
  const rating = usePublicRatingSummaryState();
  const ids = useId();
  const [search, setSearch] = useState("");
  const [minimumPrice, setMinimumPrice] = useState("");
  const [maximumPrice, setMaximumPrice] = useState("");
  const [minimumRating, setMinimumRating] = useState<MenuRatingFilter>("");
  const [refineOpen, setRefineOpen] = useState(false);
  // A `?category=` deep link is the active section from the first paint (and in server-rendered HTML).
  const [active, setActive] = useState(() => {
    const requested = new URL(routePath, "https://signature.invalid").searchParams.get("category");
    return requested && categories.some((category) => category.id === requested) ? requested : categories[0]?.id ?? "";
  });
  const title = content.menu?.title?.trim() || "Menu";
  const categoryIds = categories.map((category) => category.id).join("|");
  const intro = content.menu?.intro?.trim();

  const { entries, filtering, results, groups: resultGroups } = signatureMenuResults(categories, { search, minimumPrice, maximumPrice, rating: minimumRating }, (key) => rating.menuItems.get(key));
  const cover = entries.find((entry) => entry.item.featured && entry.item.imageUrl) ?? entries.find((entry) => entry.item.imageUrl);
  const currency = entries[0]?.item.price.currency;
  const clear = () => { setSearch(""); setMinimumPrice(""); setMaximumPrice(""); setMinimumRating(""); };

  const sectionId = (categoryId: string) => filtering ? `sg-mn-res-${categoryId}` : `sg-mn-cat-${categoryId}`;
  const scrollToCategory = (categoryId: string, smooth = true) => {
    const root = rootRef.current;
    // Spreads are measured at an anchor outside their entrance animation, which shifts them until they appear.
    const target = root?.ownerDocument.getElementById(filtering ? sectionId(categoryId) : `sg-mn-at-${categoryId}`);
    const view = target?.ownerDocument.defaultView;
    if (!root || !target || !view) return;
    // Land the section just under the sticky masthead and contents bar.
    const headerHeight = root.querySelector<HTMLElement>(".sg-header")?.offsetHeight ?? 0;
    const barHeight = root.querySelector<HTMLElement>(".sg-mn-contents")?.offsetHeight ?? 0;
    const gap = headerHeight + barHeight + 12;
    const top = target.getBoundingClientRect().top + view.scrollY - gap;
    view.scrollTo({ top: Math.max(0, top), behavior: smooth && !reducedMotion(view, content.settings?.disableAnimations) ? "smooth" : "auto" });
    // Settle any small remaining difference (an image above finishing its layout) once scrolling stops.
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      view.removeEventListener("scrollend", settle);
      const offBy = target.getBoundingClientRect().top - gap;
      if (Math.abs(offBy) > 2 && Math.abs(offBy) < 80) view.scrollTo({ top: view.scrollY + offBy, behavior: "auto" });
      setActive(categoryId);
    };
    view.addEventListener("scrollend", settle);
    view.setTimeout(settle, 1400);
    setActive(categoryId);
  };

  // `/menu?category=<id>` opens the menu at that category (after the host page has settled its own scroll).
  const requestedCategory = new URL(routePath, "https://signature.invalid").searchParams.get("category");
  useEffect(() => {
    if (!requestedCategory || !categories.some((category) => category.id === requestedCategory)) return;
    setActive(requestedCategory);
    const timer = setTimeout(() => scrollToCategory(requestedCategory, false), 0);
    return () => clearTimeout(timer);
    // Runs once per requested route (scrollToCategory reads the latest render), not on every render.
  }, [routePath]);

  // Highlight the category being read. A scroll listener works the same in the page, the gallery preview and the editor's iframe.
  useEffect(() => {
    const root = rootRef.current;
    const view = previewWindow ?? root?.ownerDocument.defaultView ?? undefined;
    if (!root || !view || filtering) return;
    const update = () => {
      const offset = Number.parseFloat(getComputedStyle(root).getPropertyValue("--sg-header-h")) || 80;
      let current = categories[0]?.id ?? "";
      for (const category of categories) {
        const section = root.ownerDocument.getElementById(`sg-mn-cat-${category.id}`);
        if (section && section.getBoundingClientRect().top - offset - 120 <= 0) current = category.id;
      }
      setActive(current);
    };
    update();
    view.addEventListener("scroll", update, { passive: true });
    return () => view.removeEventListener("scroll", update);
    // Keyed on the category ids: the categories array itself is rebuilt on every render.
  }, [categoryIds, filtering, previewWindow]);

  useEffect(() => {
    if (!refineOpen) return;
    const documentRef = rootRef.current?.ownerDocument;
    if (!documentRef) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { setRefineOpen(false); refineButtonRef.current?.focus(); } };
    documentRef.addEventListener("keydown", onKeyDown);
    return () => documentRef.removeEventListener("keydown", onKeyDown);
  }, [refineOpen]);

  const backToTop = () => {
    const root = rootRef.current;
    if (!root) return;
    root.scrollIntoView({ block: "start", behavior: reducedMotion(root.ownerDocument.defaultView, content.settings?.disableAnimations) ? "auto" : "smooth" });
    root.ownerDocument.getElementById("sg-main")?.focus({ preventScroll: true });
  };

  const counts = (category: Category) => filtering ? results.filter((entry) => entry.categoryId === category.id).length : category.items.length;

  return <SignatureLayout content={content} model={model} mediaBasePath={mediaBasePath} previewWindow={previewWindow} brandStyle={brandStyle} current="menu" page="menu" rootRef={rootRef}>
    <div className="sg-mn">
      <header className={`sg-mn-mast${cover ? "" : " sg-mn-mast--plain"}`}>
        <p className="sg-mn-running" aria-hidden="true"><span>{content.businessName}</span><i /><span>The Menu · {plural(categories.length, "section", "sections")}</span></p>
        <h1 className="sg-mn-title">{title}</h1>
        <div className="sg-mn-mast-grid">
          <div className="sg-mn-mast-copy">
            {missingItem && <p className="sg-mn-note" role="status">This dish isn’t on the menu. <a href={`${base}/menu`}>See the full menu</a></p>}
            {intro && <p className="sg-mn-intro">{intro}</p>}
            {entries.length > 0 && <div className="sg-mn-tools">
              <label className="sg-mn-search"><span className="sg-no">Search</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search dishes and drinks" aria-label="Search dishes and drinks" /></label>
              <div className="sg-mn-tool-row">
                <button ref={refineButtonRef} type="button" className="sg-mn-refine-toggle" aria-expanded={refineOpen} aria-controls={`${ids}-refine`} onClick={() => setRefineOpen((open) => !open)}>Refine<span aria-hidden="true">{refineOpen ? "−" : "+"}</span></button>
                {filtering && <button type="button" className="sg-mn-clear" onClick={clear}>Clear</button>}
              </div>
              <div className="sg-mn-refine" id={`${ids}-refine`} hidden={!refineOpen}>
                <label><span className="sg-no">Rating</span><select aria-label="Filter menu by rating" value={minimumRating} disabled={rating.loading} onChange={(event) => setMinimumRating(event.target.value as MenuRatingFilter)}><option value="">All ratings</option><option value="no-rating">No rating</option>{[5, 4, 3, 2, 1].map((value) => <option key={value} value={String(value)}>{value === 5 ? "5 stars" : `${value} stars & up`}</option>)}</select></label>
                <fieldset><legend className="sg-no">Price{currency ? ` (${currency})` : ""}</legend>
                  <input aria-label="Minimum price" type="number" min="0" step="0.01" placeholder="Min" value={minimumPrice} onChange={(event) => setMinimumPrice(event.target.value)} />
                  <input aria-label="Maximum price" type="number" min="0" step="0.01" placeholder="Max" value={maximumPrice} onChange={(event) => setMaximumPrice(event.target.value)} />
                </fieldset>
              </div>
              <p className="sg-mn-count" aria-live="polite">{filtering ? `${plural(results.length, "dish matches", "dishes match")}${minimumRating === "no-rating" ? " without a public rating" : minimumRating ? ` rated ${minimumRating} stars & up` : ""}` : ""}</p>
            </div>}
          </div>
          {cover && <figure className="sg-mn-cover">
            <a className="sg-mn-cover-img" href={itemPath(base, cover.category.id, cover.item.id)} tabIndex={-1}><SignatureImage src={resolve(cover.item.imageUrl!)} alt={cover.item.imageAlt ?? cover.item.name} loading="eager" fallbackLetter={cover.item.name.slice(0, 1).toUpperCase()} /></a>
            <figcaption><b>Fig. 1</b> {cover.item.name}</figcaption>
          </figure>}
        </div>
      </header>

      {categories.length > 0 && <nav className="sg-mn-contents" aria-label="Menu sections">
        <p className="sg-mn-contents-label" aria-hidden="true">Contents</p>
        <ul>{categories.map((category, index) => <li key={category.id}><button type="button" aria-current={active === category.id ? "true" : undefined} disabled={filtering && counts(category) === 0} onClick={() => scrollToCategory(category.id)}><span className="sg-mn-chip-letter" aria-hidden="true">{letter(index)}</span>{category.name}<span className="sg-mn-chip-count"><span className="sg-sr-only">, </span>{plural(counts(category), "dish", "dishes")}</span></button></li>)}</ul>
      </nav>}

      {categories.length === 0 && <p className="sg-mn-empty">Menu coming soon.</p>}

      {filtering ? <section className="sg-mn-results" aria-label="Search results">
        {results.length === 0 ? <div className="sg-mn-empty"><p>No dishes match your search.</p><button type="button" className="sg-link" onClick={clear}>Clear search and filters</button></div>
          : resultGroups.filter((group) => group.entries.length > 0).map((group) => <section className="sg-mn-result-group" id={`sg-mn-res-${group.category.id}`} key={group.category.id} aria-labelledby={`sg-mn-res-${group.category.id}-title`}>
            <p className="sg-no">{letter(categories.indexOf(group.category))}{typeLabel(group.category) ? ` · ${typeLabel(group.category)}` : ""}</p>
            <h2 id={`sg-mn-res-${group.category.id}-title`}>{group.category.name}</h2>
            <ul className="sg-mn-list sg-mn-list--two">{group.entries.map((entry) => <DishEntry key={entry.key} entry={entry} base={base} rating={rating} />)}</ul>
          </section>)}
      </section> : categories.map((category, index) => {
        const features = featuresOf(category, cover?.category.id === category.id ? cover.item.id : undefined);
        const [first, second] = features;
        const side = index % 2 === 0 ? "even" : "odd";
        const many = category.items.length > 5;
        return <Fragment key={category.id}><span className="sg-mn-anchor" id={`sg-mn-at-${category.id}`} aria-hidden="true" /><BuiltInCafeReveal><section className={`sg-mn-spread sg-mn-spread--${side}${features.length ? "" : " sg-mn-spread--type"}`} id={`sg-mn-cat-${category.id}`} aria-labelledby={`sg-mn-cat-${category.id}-title`}>
          <p className="sg-mn-folio" aria-hidden="true"><span>{content.businessName}</span><i /><span>Section {pad(index)}</span></p>
          <div className="sg-mn-spread-grid">
            {first && <div className="sg-mn-media">
              <figure className="sg-mn-fig sg-mn-fig--arch">
                <a className="sg-mn-fig-img" href={itemPath(base, category.id, first.id)} tabIndex={-1}><SignatureImage src={resolve(first.imageUrl!)} alt={first.imageAlt ?? first.name} fallbackLetter={first.name.slice(0, 1).toUpperCase()} /></a>
                <figcaption><span className="sg-mn-fig-name">{first.name}</span> <b>{priceOf(first)}</b>{first.description?.trim() && <span className="sg-mn-fig-desc">{first.description}</span>}</figcaption>
              </figure>
            </div>}
            <div className="sg-mn-text">
              <header className="sg-mn-opener">
                <p className="sg-no">{letter(index)}{typeLabel(category) ? ` · ${typeLabel(category)}` : ""}</p>
                <h2 id={`sg-mn-cat-${category.id}-title`}>{category.name}</h2>
                {category.description?.trim() && <p className="sg-mn-cat-desc">{category.description}</p>}
              </header>
              <ul className={`sg-mn-list${many || !first ? " sg-mn-list--two" : ""}`}>{category.items.map((item) => <DishEntry key={item.id} entry={{ key: `${category.id}/${item.id}`, category, item, name: item.name, description: item.description ?? "", categoryId: category.id, price: item.price.amount }} base={base} rating={rating} />)}</ul>
              {second && <figure className="sg-mn-fig sg-mn-fig--plate">
                <a className="sg-mn-fig-img" href={itemPath(base, category.id, second.id)} tabIndex={-1}><SignatureImage src={resolve(second.imageUrl!)} alt={second.imageAlt ?? second.name} fallbackLetter={second.name.slice(0, 1).toUpperCase()} /></a>
                <figcaption><span className="sg-mn-fig-name">{second.name}</span> <b>{priceOf(second)}</b>{second.description?.trim() && <span className="sg-mn-fig-desc">{second.description}</span>}</figcaption>
              </figure>}
            </div>
          </div>
        </section></BuiltInCafeReveal></Fragment>;
      })}

      <footer className="sg-mn-end">
        <p className="sg-no">End of the menu</p>
        <div><button type="button" className="sg-link" onClick={backToTop}>Back to top</button>{contactRenders && <a className="sg-btn" href={`${base}#contacts`}>Visit us<span aria-hidden="true">→</span></a>}</div>
      </footer>
    </div>
  </SignatureLayout>;
}

/**
 * Signature dish page: a single magazine page for one menu item, with the same reviews
 * (published: PublicEngagement; editor: preview reviews) and related dishes as before.
 */
export function SignatureCafeMenuItem({ content, navigation, mediaBasePath, previewWindow, brandStyle, category, item, publicReviews, previewReviews }: Shared & { category: Category; item: Item; publicReviews?: ReactNode; previewReviews?: ReactNode }) {
  const model = signatureModel(content, navigation);
  const { base, categories } = model;
  const resolve = signatureMediaResolver(mediaBasePath);
  const allItems = (content.menu?.categories ?? []).flatMap((entry) => entry.items.map((dish) => ({ category: entry, item: dish })));
  const others = allItems.filter((entry) => !(entry.category.id === category.id && entry.item.id === item.id));
  const related = [...others.filter((entry) => entry.category.id === category.id), ...others.filter((entry) => entry.category.id !== category.id)].slice(0, 3);
  const position = categories.findIndex((entry) => entry.id === category.id);
  const reviews = publicReviews ?? previewReviews;

  return <SignatureLayout content={content} model={model} mediaBasePath={mediaBasePath} previewWindow={previewWindow} brandStyle={brandStyle} current="menu" page="menu-item">
    <div className="sg-mn sg-item">
      <nav className="sg-item-crumbs" aria-label="Breadcrumb"><a href={`${base}/menu`}>Menu</a><span aria-hidden="true">/</span><a href={`${base}/menu?category=${encodeURIComponent(category.id)}`}>{category.name}</a><span aria-hidden="true">/</span><span aria-current="page">{item.name}</span></nav>
      <article className={`sg-item-page${item.imageUrl ? "" : " sg-item-page--plain"}`} aria-labelledby="sg-item-title">
        {item.imageUrl && <figure className="sg-item-fig"><div className="sg-item-img"><SignatureImage src={resolve(item.imageUrl)} alt={item.imageAlt ?? item.name} loading="eager" fallbackLetter={item.name.slice(0, 1).toUpperCase()} /></div></figure>}
        <div className="sg-item-copy">
          <p className="sg-no">{position >= 0 ? `${letter(position)} · ` : ""}{category.name}{typeLabel(category) ? ` · ${typeLabel(category)}` : ""}</p>
          <h1 id="sg-item-title">{item.name}</h1>
          <p className="sg-item-price">{priceOf(item)}</p>
          {item.featured && <span className="sg-mn-tag">House favourite</span>}
          {item.description?.trim() && <p className="sg-item-desc">{item.description}</p>}
          <a className="sg-link sg-item-back" href={`${base}/menu`}>Back to menu</a>
        </div>
      </article>

      {reviews && <div className="sg-item-reviews">{reviews}</div>}

      {related.length > 0 && <section className="sg-item-related" aria-labelledby="sg-item-related-title">
        <h2 id="sg-item-related-title">More from the menu</h2>
        <ul>{related.map((entry) => <li key={`${entry.category.id}/${entry.item.id}`}>
          <a href={itemPath(base, entry.category.id, entry.item.id)}>
            {entry.item.imageUrl && <span className="sg-item-related-img"><SignatureImage src={resolve(entry.item.imageUrl)} alt="" fallbackLetter={entry.item.name.slice(0, 1).toUpperCase()} /></span>}
            <span className="sg-no">{entry.category.name}</span>
            <span className="sg-item-related-name">{entry.item.name}<b>{priceOf(entry.item)}</b></span>
            {entry.item.description?.trim() && <span className="sg-item-related-desc">{entry.item.description}</span>}
          </a>
        </li>)}</ul>
      </section>}
    </div>
  </SignatureLayout>;
}
