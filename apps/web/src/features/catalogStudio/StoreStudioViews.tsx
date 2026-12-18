import { useState } from "react";
import { ArrowDown, ArrowUp, Check as CheckIcon, ImagePlus, LoaderCircle, Plus, Save, Star, Trash2, X } from "lucide-react";
import type { CafeWebsiteContentV3, Product, ProductCategory } from "@habesha/contracts";
import { Check, Group, IconButton, Photo, Text, VisibilitySwitch, moveInArray, optionalText, type StudioApi } from "./CatalogStudio";

type Content = CafeWebsiteContentV3;
type Api = StudioApi<Content>;

/**
 * Where products live. Template defaults keep them in the content (saved with the defaults); a
 * customer's store keeps them in the store's product records, saved one product at a time.
 */
export type ProductChannel = {
  mode: "content" | "live";
  products: Product[];
  categories: ProductCategory[];
  busy: boolean;
  error?: string;
  saveProduct: (product: Product, isNew: boolean) => Promise<boolean>;
  deleteProduct: (productId: string) => Promise<boolean>;
  addCategory: (name: string) => Promise<boolean>;
  deleteCategory: (categoryId: string) => Promise<boolean>;
  /** Content mode only: rename and reorder categories. */
  renameCategory?: (categoryId: string, name: string) => void;
  moveCategory?: (from: number, to: number) => void;
};

export const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/gu, "").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 80) || "item";
const mediaIdOf = (url: string) => url.match(/^\/media\/([0-9a-f-]{36})$/u)?.[1];
/** Matches the storefront: a section is hidden only when it exists and is switched off. */
const shown = (content: Content, type: "about" | "contact") => !content.presentation.sections.some((section) => section.type === type && !section.visible);
function setShown(draft: Content, type: "about" | "contact", visible: boolean) {
  const existing = draft.presentation.sections.find((section) => section.type === type);
  if (existing) existing.visible = visible;
  else draft.presentation.sections.push({ id: type, type, title: type === "about" ? "About" : "Contact", navLabel: type === "about" ? "About" : "Contact", visible });
  draft.presentation.visibleSections[type] = visible;
}
const money = (value: string) => Number.isFinite(Number(value)) ? new Intl.NumberFormat("en-ET", { maximumFractionDigits: 2 }).format(Number(value)) : value;

export function renderStoreView(view: string, api: Api, channel: ProductChannel) {
  switch (view) {
    case "storefront": return <Storefront api={api} />;
    case "products": return <Products api={api} channel={channel} />;
    case "categories": return <Categories api={api} channel={channel} />;
    case "drop": return <Drop api={api} channel={channel} />;
    case "about": return <About api={api} />;
    case "contact": return <Contact api={api} />;
    default: return <Details api={api} />;
  }
}

/* ---------- storefront ---------- */
function Storefront({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  return <>
    <Group title="Store name">
      <Text label="Store name" value={content.businessName} max={200} serif required onChange={(value) => edit((draft) => { draft.businessName = value; })} />
      <Text label="One-line description" value={content.description} area rows={2} max={5000} required hint="Shown in the footer and in search results." onChange={(value) => edit((draft) => { draft.description = value; })} />
    </Group>
    <Group title="Announcement bar" hint="The strip above the header. Leave empty for the template’s line.">
      <Text label="Announcement" value={content.hero.supportingNote} max={240} placeholder="FREE DELIVERY IN ADDIS OVER 2,000 ETB" onChange={(value) => edit((draft) => { draft.hero.supportingNote = optionalText(value); })} />
    </Group>
    <Group title="Headline">
      <Text label="Headline" value={content.hero.title} area rows={2} max={200} serif required hint="Press Enter for a line break." onChange={(value) => edit((draft) => { draft.hero.title = value; })} />
      <Text label="Text under the headline" value={content.hero.description} area rows={3} max={1000} required onChange={(value) => edit((draft) => { draft.hero.description = value; })} />
      <div className="ts-two">
        <Text label="Shop button" value={content.hero.primaryActionLabel} max={80} placeholder="Shop the collection" onChange={(value) => edit((draft) => { draft.hero.primaryActionLabel = optionalText(value); })} />
        <Text label="Second link" value={content.hero.secondaryActionLabel} max={80} placeholder={`Get to know ${content.businessName}`} onChange={(value) => edit((draft) => { draft.hero.secondaryActionLabel = optionalText(value); })} />
      </div>
    </Group>
    <Group title="Hero image" hint="Without an image the hero shows a bold type poster with your store name.">
      <Photo label="Hero image" url={content.hero.imageUrl} alt={content.hero.imageAlt} host={host} onPick={() => pick({ title: "Hero image", current: content.hero.imageUrl, alt: content.hero.imageAlt, removable: true, apply: (choice) => edit((draft) => { if (choice) { draft.hero.imageUrl = choice.url; draft.hero.imageAlt = choice.alt; } else { delete draft.hero.imageUrl; delete draft.hero.imageAlt; } }) })} />
    </Group>
  </>;
}

/* ---------- products ---------- */
function blankProduct(currency: Product["price"], categoryId: string | null): Product {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), slug: "", name: "", shortDescription: "", description: "", price: currency, categoryId, images: [], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "published", createdAt: now, updatedAt: now };
}

function Products({ api, channel }: { api: Api; channel: ProductChannel }) {
  const { host, open, setOpen } = api;
  const [creating, setCreating] = useState<Product>();
  const [filter, setFilter] = useState("all");
  const products = channel.products.filter((product) => filter === "all" || (filter === "none" ? !product.categoryId : product.categoryId === filter));
  const categoryName = (id: string | null) => channel.categories.find((category) => category.id === id)?.name ?? "No category";
  return <>
    {channel.mode === "live" && <p className="cs-note" role="note">Products are saved to your store when you press <b>Save product</b>. Publish the website to put product changes online.</p>}
    {channel.error && <p className="ts-msg ts-msg--error" role="alert">{channel.error}</p>}
    <Group title="All products" hint="Open a product to edit it." className="cs-list">
      <div className="cs-filter"><label className="ts-field"><span>Show</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All products ({channel.products.length})</option>{channel.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}<option value="none">No category</option></select></label></div>
      {products.length === 0 && !creating && <p className="ts-empty">No products here yet.</p>}
      <ol className="ts-rows cs-products">{products.map((product) => {
        const isOpen = open === product.id;
        return <li key={product.id} className={`ts-row-wrap${isOpen ? " is-open" : ""}`}>
          <div className={`ts-row${product.featured ? " is-featured" : ""}`}>
            <button type="button" className="ts-row-main" aria-expanded={isOpen} onClick={() => { setCreating(undefined); setOpen(isOpen ? undefined : product.id); }}>
              <span className="ts-row-thumb">{product.images[0] ? <img src={host.media.resolve(product.images[0].imageUrl)} alt="" /> : <span>{product.name.charAt(0)}</span>}</span>
              <span className="ts-row-txt"><b>{product.name}</b><small>{categoryName(product.categoryId)} · {product.publicationStatus === "draft" ? "Hidden (draft)" : product.availability === "unavailable" ? "Sold out" : product.availability === "preorder" ? "Pre-order" : "In stock"}</small></span>
              {product.featured && <Star size={15} className="ts-row-star" aria-label="Featured" />}
              <span className="ts-price">{product.salePrice ? <><s>{money(product.price)}</s> {money(product.salePrice)}</> : money(product.price)}</span>
            </button>
          </div>
          {isOpen && <ProductCard key={product.id} api={api} channel={channel} initial={product} isNew={false} close={() => setOpen(undefined)} />}
        </li>;
      })}</ol>
      {creating ? <div className="cs-newproduct"><ProductCard api={api} channel={channel} initial={creating} isNew close={() => setCreating(undefined)} /></div>
        : <button type="button" className="ts-add" disabled={channel.busy} onClick={() => { setOpen(undefined); setCreating(blankProduct("0", filter !== "all" && filter !== "none" ? filter : channel.categories[0]?.id ?? null)); }}><Plus size={16} aria-hidden="true" />Add a product</button>}
    </Group>
  </>;
}

function ProductCard({ api, channel, initial, isNew, close }: { api: Api; channel: ProductChannel; initial: Product; isNew: boolean; close: () => void }) {
  const { pick, host } = api;
  const [draft, setDraft] = useState<Product>(initial);
  const [problem, setProblem] = useState("");
  const set = (mutate: (target: Product) => void) => setDraft((current) => { const next = structuredClone(current); mutate(next); return next; });
  const changed = JSON.stringify(draft) !== JSON.stringify(initial);
  const issues = [
    !draft.name.trim() && "Give the product a name.",
    !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u.test(draft.price) && "Enter the price as a number, like 1250 or 1250.50.",
    draft.salePrice && !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u.test(draft.salePrice) && "Enter the sale price as a number.",
    draft.salePrice && Number(draft.salePrice) >= Number(draft.price) && "The sale price must be lower than the regular price.",
    draft.images.length === 0 && "Add at least one product photo.",
  ].filter((issue): issue is string => Boolean(issue));
  const save = async () => {
    if (issues.length) { setProblem(issues[0]!); return; }
    setProblem("");
    const taken = new Set(channel.products.filter((product) => product.id !== draft.id).map((product) => product.slug));
    let slug = draft.slug || slugify(draft.name); let n = 2;
    while (taken.has(slug)) slug = `${slugify(draft.name)}-${n++}`;
    const ok = await channel.saveProduct({ ...draft, slug, updatedAt: new Date().toISOString() }, isNew);
    if (ok) close();
  };
  const addPhoto = () => pick({ title: `A photo of ${draft.name || "the product"}`, uploadsOnly: true, apply: (choice) => {
    if (!choice) return;
    const id = mediaIdOf(choice.url);
    if (!id) { setProblem("Product photos must be uploaded images."); return; }
    set((target) => { if (!target.images.some((image) => image.id === id)) target.images.push({ id, imageUrl: choice.url, alt: choice.alt }); });
  } });
  return <div className="ts-tag cs-product" aria-label={isNew ? "New product" : `Edit ${initial.name}`}>
    <div className="ts-field"><span>Photos <em>{draft.images.length}/12</em></span>
      <div className="cs-thumbs">{draft.images.map((image, index) => <span key={image.id} className={`cs-thumb${index === 0 ? " is-cover" : ""}`}>
        <img src={host.media.resolve(image.imageUrl)} alt={image.alt} />
        {index === 0 && <b className="cs-thumb-badge">Cover</b>}
        <span className="cs-thumb-tools">
          {index > 0 && <IconButton label="Make this the cover photo" onClick={() => set((target) => { moveInArray(target.images, index, 0); })}><ArrowUp size={13} aria-hidden="true" /></IconButton>}
          <IconButton danger label={`Remove photo ${index + 1}`} onClick={() => set((target) => { target.images.splice(index, 1); })}><X size={13} aria-hidden="true" /></IconButton>
        </span>
      </span>)}
        {draft.images.length < 12 && <button type="button" className="cs-thumb cs-thumb--add" onClick={addPhoto}><ImagePlus size={18} aria-hidden="true" /><span>Add photo</span></button>}
      </div>
    </div>
    <Text label="Product name" value={draft.name} max={160} serif required onChange={(value) => set((target) => { target.name = value; if (isNew) target.slug = ""; })} />
    <div className="ts-two">
      <label className="ts-field"><span>Price · {api.content.productCatalog.currency}</span><input inputMode="decimal" value={draft.price} onChange={(event) => { const value = event.target.value.trim(); set((target) => { target.price = value; }); }} /></label>
      <label className="ts-field"><span>Sale price (optional)</span><input inputMode="decimal" value={draft.salePrice ?? ""} placeholder="—" onChange={(event) => { const value = event.target.value.trim(); set((target) => { if (value) target.salePrice = value; else delete target.salePrice; }); }} /></label>
    </div>
    <div className="ts-two">
      <label className="ts-field"><span>Category</span><select value={draft.categoryId ?? ""} onChange={(event) => { const value = event.target.value; set((target) => { target.categoryId = value || null; }); }}><option value="">No category</option>{channel.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <label className="ts-field"><span>Stock</span><select value={draft.availability} onChange={(event) => { const value = event.target.value as Product["availability"]; set((target) => { target.availability = value; }); }}><option value="available">In stock</option><option value="preorder">Pre-order</option><option value="unavailable">Sold out</option></select></label>
    </div>
    <Text label="Short description" value={draft.shortDescription} area rows={2} max={500} hint="Shown on product cards." onChange={(value) => set((target) => { target.shortDescription = value; })} />
    <Text label="Full description" value={draft.description} area rows={4} max={5000} hint="Shown on the product page." onChange={(value) => set((target) => { target.description = value; })} />
    <Text label="Colours" value={draft.colors.join(", ")} max={1000} hint="Separate with commas." onChange={(value) => set((target) => { target.colors = value.split(",").map((entry) => entry.trim()).filter(Boolean).slice(0, 24).map((entry) => entry.slice(0, 40)); })} />
    <div className="ts-field"><span>Details</span>
      <ol className="cs-specs">{draft.specifications.map((spec, index) => <li key={index}>
        <input aria-label={`Detail ${index + 1} name`} value={spec.name} maxLength={80} placeholder="Material" onChange={(event) => { const value = event.target.value; set((target) => { target.specifications[index]!.name = value; }); }} />
        <input aria-label={`Detail ${index + 1} value`} value={spec.value} maxLength={300} placeholder="100% cotton" onChange={(event) => { const value = event.target.value; set((target) => { target.specifications[index]!.value = value; }); }} />
        <IconButton danger label={`Remove detail ${index + 1}`} onClick={() => set((target) => { target.specifications.splice(index, 1); })}><X size={13} aria-hidden="true" /></IconButton>
      </li>)}</ol>
      <button type="button" className="ts-btn ts-btn--sm" disabled={draft.specifications.length >= 40} onClick={() => set((target) => { target.specifications.push({ name: "Detail", value: "Value" }); })}><Plus size={13} aria-hidden="true" />Add a detail</button>
    </div>
    <div className="cs-checks">
      <Check label={<><Star size={14} aria-hidden="true" />Featured on the homepage</>} checked={draft.featured} onChange={(featured) => set((target) => { target.featured = featured; })} />
      <Check label="Live in the store" hint="Untick to keep it as a hidden draft." checked={draft.publicationStatus === "published"} onChange={(on) => set((target) => { target.publicationStatus = on ? "published" : "draft"; })} />
    </div>
    {problem && <p className="ts-msg ts-msg--error" role="alert">{problem}</p>}
    <footer className="ts-tag-foot">
      {!isNew && <button type="button" className="ts-btn ts-btn--danger" disabled={channel.busy} onClick={() => { if (window.confirm(`Delete “${initial.name}”?${channel.mode === "live" ? " It is removed from the store straight away." : ""}`)) void channel.deleteProduct(initial.id).then((ok) => { if (ok) close(); }); }}><Trash2 size={14} aria-hidden="true" />Delete</button>}
      <span className="ts-gap" />
      <button type="button" className="ts-btn" disabled={channel.busy} onClick={() => { if (!changed || window.confirm("Discard the changes to this product?")) close(); }}>Cancel</button>
      <button type="button" className="ts-btn ts-btn--primary" disabled={channel.busy || (!changed && !isNew)} onClick={() => void save()}>{channel.busy ? <LoaderCircle size={14} className="ts-spin" aria-hidden="true" /> : channel.mode === "live" ? <Save size={14} aria-hidden="true" /> : <CheckIcon size={14} aria-hidden="true" />}{channel.mode === "live" ? "Save product" : isNew ? "Add product" : "Done"}</button>
    </footer>
  </div>;
}

/* ---------- categories ---------- */
function Categories({ api, channel }: { api: Api; channel: ProductChannel }) {
  const { content, edit } = api;
  const [name, setName] = useState("");
  const count = (id: string) => channel.products.filter((product) => product.categoryId === id).length;
  const add = async () => { if (!name.trim()) return; if (await channel.addCategory(name.trim())) setName(""); };
  return <>
    <VisibilitySwitch label="Category shortcuts" on={content.productCatalog.showInNavigation} where="homepage and header" onChange={(on) => edit((draft) => { draft.productCatalog.showInNavigation = on; })} />
    {channel.error && <p className="ts-msg ts-msg--error" role="alert">{channel.error}</p>}
    <Group title="Categories" hint={channel.mode === "live" ? "Categories are saved to your store straight away. Only categories with live products appear on the site." : "Only categories that have products appear on the site."} className="cs-categories">
      {channel.categories.length === 0 && <p className="ts-empty">No categories yet.</p>}
      <ol className="cs-stack">{channel.categories.map((category, index) => <li key={category.id} className="cs-category-row">
        <span className="cs-category-no">{String(index + 1).padStart(2, "0")}</span>
        {channel.renameCategory ? <input className="cs-category-name" value={category.name} maxLength={100} aria-label={`Category ${index + 1} name`} onChange={(event) => channel.renameCategory!(category.id, event.target.value)} /> : <b className="cs-category-name">{category.name}</b>}
        <small>{count(category.id)} product{count(category.id) === 1 ? "" : "s"}</small>
        <span className="ts-tools">
          {channel.moveCategory && <IconButton label={`Move ${category.name} up`} disabled={index === 0} onClick={() => channel.moveCategory!(index, index - 1)}><ArrowUp size={14} aria-hidden="true" /></IconButton>}
          {channel.moveCategory && <IconButton label={`Move ${category.name} down`} disabled={index === channel.categories.length - 1} onClick={() => channel.moveCategory!(index, index + 1)}><ArrowDown size={14} aria-hidden="true" /></IconButton>}
          <IconButton danger label={`Delete ${category.name}`} disabled={channel.busy} onClick={() => { if (window.confirm(`Delete the “${category.name}” category? Its ${count(category.id)} products stay in the store without a category.`)) void channel.deleteCategory(category.id); }}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <form className="cs-inline-add" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <label className="ts-field"><span>New category</span><input value={name} maxLength={100} placeholder="e.g. Outerwear" onChange={(event) => setName(event.target.value)} /></label>
        <button type="submit" className="ts-btn ts-btn--primary" disabled={!name.trim() || channel.busy || channel.categories.length >= 100}><Plus size={15} aria-hidden="true" />Add</button>
      </form>
    </Group>
  </>;
}

/* ---------- featured drop ---------- */
function Drop({ api, channel }: { api: Api; channel: ProductChannel }) {
  const { content, edit, host } = api;
  const catalog = content.productCatalog;
  const featured = channel.products.filter((product) => product.featured && product.publicationStatus === "published");
  const toggle = (product: Product) => void channel.saveProduct({ ...product, featured: !product.featured, updatedAt: new Date().toISOString() }, false);
  return <>
    <VisibilitySwitch label="Featured drop" on={catalog.showFeaturedOnHome} onChange={(on) => edit((draft) => { draft.productCatalog.showFeaturedOnHome = on; })} />
    <Group title="Collection heading" hint="Also used as the title of the shop page.">
      <Text label="Heading" value={catalog.title} max={120} serif required onChange={(value) => edit((draft) => { draft.productCatalog.title = value; })} />
      <Text label="A line under it" value={catalog.description} area rows={2} max={500} onChange={(value) => edit((draft) => { draft.productCatalog.description = value; })} />
      <label className="ts-field"><span>How many to show</span><select value={catalog.featuredCount} onChange={(event) => { const value = Number(event.target.value); edit((draft) => { draft.productCatalog.featuredCount = value; }); }}>{[2, 3, 4, 6, 8, 12].map((value) => <option key={value} value={value}>{value} products</option>)}</select></label>
    </Group>
    {channel.error && <p className="ts-msg ts-msg--error" role="alert">{channel.error}</p>}
    <Group title="In the drop" hint={`${featured.length} featured · the homepage shows up to ${catalog.featuredCount}, newest first.${channel.mode === "live" ? " Starring a product saves it to the store." : ""}`} className="cs-featured">
      {channel.products.length === 0 ? <p className="ts-empty">Add products first.</p> : <div className="ts-chips">{channel.products.map((product) => <button type="button" key={product.id} className="ts-chip" aria-pressed={product.featured} disabled={channel.busy || product.publicationStatus === "draft"} title={product.publicationStatus === "draft" ? "Hidden products cannot be featured" : undefined} onClick={() => toggle(product)}>
        <span className="ts-chip-thumb">{product.images[0] ? <img src={host.media.resolve(product.images[0].imageUrl)} alt="" /> : product.name.charAt(0)}</span><span className="ts-chip-txt">{product.name}<small>{money(product.salePrice ?? product.price)} {catalog.currency}</small></span>{product.featured && <Star size={14} aria-hidden="true" />}
      </button>)}</div>}
    </Group>
  </>;
}

/* ---------- about ---------- */
function About({ api }: { api: Api }) {
  const { content, edit } = api;
  const about = content.about ?? { title: "A little about us", story: "" };
  const setAbout = (mutate: (target: NonNullable<Content["about"]>) => void) => edit((draft) => { draft.about ??= { title: "A little about us", story: "" }; mutate(draft.about); });
  return <>
    <VisibilitySwitch label="About the store" on={shown(content, "about")} onChange={(on) => edit((draft) => setShown(draft, "about", on))} />
    <Group title="A note from the store" hint="The section only appears when the note has some text.">
      <Text label="Heading" value={about.title} max={120} serif onChange={(value) => setAbout((target) => { target.title = value || "A little about us"; })} />
      <Text label="The note" value={about.story} area rows={6} max={5000} onChange={(value) => setAbout((target) => { target.story = value; })} />
    </Group>
  </>;
}

/* ---------- contact & orders ---------- */
function Contact({ api }: { api: Api }) {
  const { content, edit } = api;
  const contact = content.contact ?? {};
  const commerce = content.productCatalog.commerce ?? { fulfillment: "both" as const };
  const setContact = (mutate: (target: NonNullable<Content["contact"]>) => void) => edit((draft) => { draft.contact ??= {}; mutate(draft.contact); });
  const setAddress = (key: "street" | "locality" | "region" | "country", value: string) => setContact((target) => { target.address = { ...target.address, [key]: optionalText(value) }; });
  const setCommerce = (mutate: (target: NonNullable<Content["productCatalog"]["commerce"]>) => void) => edit((draft) => { draft.productCatalog.commerce = { fulfillment: "both", ...draft.productCatalog.commerce }; mutate(draft.productCatalog.commerce); });
  return <>
    <VisibilitySwitch label="Contact block" on={shown(content, "contact")} onChange={(on) => edit((draft) => setShown(draft, "contact", on))} />
    <Group title="Contact" hint="Phone numbers may use digits, spaces, +, ( ) and -.">
      <div className="ts-two">
        <Text label="Phone" type="tel" value={contact.phone} max={40} onChange={(value) => setContact((target) => { target.phone = optionalText(value); })} />
        <Text label="Email" type="email" value={contact.email} max={254} onChange={(value) => setContact((target) => { target.email = optionalText(value.trim()); })} />
      </div>
      <div className="ts-two">
        <Text label="City" value={contact.address?.locality} max={120} onChange={(value) => setAddress("locality", value)} />
        <Text label="Region" value={contact.address?.region} max={120} onChange={(value) => setAddress("region", value)} />
      </div>
      <Text label="WhatsApp number for orders" value={content.productCatalog.whatsappNumber} max={40} onChange={(value) => edit((draft) => { draft.productCatalog.whatsappNumber = optionalText(value.trim()); })} />
    </Group>
    <Group title="Orders" hint="Used by the cart and checkout.">
      <div className="ts-field"><span>How customers get their order</span>
        <div className="ts-seg ts-seg--field" role="radiogroup" aria-label="Fulfilment">{([["delivery", "Delivery"], ["pickup", "Pickup"], ["both", "Both"]] as const).map(([value, label]) => <button type="button" role="radio" key={value} aria-checked={commerce.fulfillment === value} aria-pressed={commerce.fulfillment === value} onClick={() => setCommerce((target) => { target.fulfillment = value; })}><span>{label}</span></button>)}</div>
      </div>
      <Text label={`Delivery fee · ${content.productCatalog.currency}`} value={commerce.deliveryFee} max={14} placeholder="Leave empty to confirm the fee later" onChange={(value) => setCommerce((target) => { if (value.trim()) target.deliveryFee = value.trim(); else delete target.deliveryFee; })} />
      <Text label="Bank transfer instructions" value={commerce.manualTransferInstructions} area rows={3} max={1200} hint="Shown to customers who choose to pay by transfer." onChange={(value) => setCommerce((target) => { target.manualTransferInstructions = optionalText(value); })} />
    </Group>
  </>;
}

/* ---------- site details ---------- */
const brutalDefaults = { primary: "#F5E900", secondary: "#D1C700", background: "#FFFFFF", text: "#111111" };
function Details({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const colours = content.presentation.brandColors ?? brutalDefaults;
  const labels: Array<[keyof typeof brutalDefaults, string]> = [["primary", "Highlighter"], ["secondary", "Second highlight"], ["background", "Paper"], ["text", "Ink & borders"]];
  return <>
    <Group title="Logo" hint="Replaces the store name in the header.">
      <Photo label="Logo" url={content.logo?.imageUrl} alt={content.logo?.imageAlt} host={host} onPick={() => pick({ title: "Logo", intro: "A wide PNG with a transparent background works best.", current: content.logo?.imageUrl, alt: content.logo?.imageAlt, removable: true, apply: (choice) => edit((draft) => { if (choice) draft.logo = { imageUrl: choice.url, imageAlt: choice.alt }; else delete draft.logo; }) })} />
    </Group>
    <Group title="Store colours" hint="Keep strong contrast between paper and ink.">
      <div className="cs-swatches">{labels.map(([key, label]) => <label key={key} className="cs-swatch"><input type="color" value={colours[key]} onChange={(event) => { const value = event.target.value; edit((draft) => { draft.presentation.brandColors = { ...(draft.presentation.brandColors ?? brutalDefaults), [key]: value }; }); }} /><span>{label}<small>{colours[key].toUpperCase()}</small></span></label>)}</div>
      {content.presentation.brandColors && <button type="button" className="ts-btn ts-btn--sm" onClick={() => edit((draft) => { delete draft.presentation.brandColors; })}>Restore the template’s colours</button>}
      <Check label="Turn off animations on the website" checked={content.settings?.disableAnimations ?? false} onChange={(disableAnimations) => edit((draft) => { draft.settings = { ...draft.settings, disableAnimations }; })} />
    </Group>
    <Group title="Search & sharing">
      <Text label="Page title" value={content.seo.title} max={300} required onChange={(value) => edit((draft) => { draft.seo.title = value; })} />
      <Text label="Search description" value={content.seo.description} area rows={3} max={1000} required onChange={(value) => edit((draft) => { draft.seo.description = value; })} />
    </Group>
    {host.siteAddress && <Group title="Website"><div className="ts-field"><span>Website address</span><a className="ts-address" href={host.siteAddress} target="_blank" rel="noreferrer">{host.siteAddress}</a></div></Group>}
  </>;
}
