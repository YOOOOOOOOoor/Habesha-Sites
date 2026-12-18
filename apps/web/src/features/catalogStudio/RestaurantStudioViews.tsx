import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check as CheckIcon, GripVertical, ImagePlus, Plus, Star, Trash2, X } from "lucide-react";
import { createRestaurantAppearanceDefaults, type SharedWebsiteContentV1 } from "@habesha/contracts";
import { readStudioSettings, setStudioSectionHidden, writeStudioSettings } from "@/templates/studioSettings";
import { Check, Group, IconButton, Photo, Text, VisibilitySwitch, moveInArray, optionalText, studioId, useDragReorder, type StudioApi } from "./CatalogStudio";

type Content = SharedWebsiteContentV1;
type Api = StudioApi<Content>;
type Media = NonNullable<Content["hero"]>["image"];
type Category = NonNullable<Content["modules"]["menu"]>["categories"][number];

const luxuryOf = (api: Api) => api.skin.id === "sable";
const words = (api: Api) => luxuryOf(api)
  ? { item: "Dish", items: "Dishes", category: "Course", categories: "Courses", addItem: "Add a dish", addCategory: "Add a course", featured: "signature dishes", featuredMax: 4 }
  : { item: "Plate", items: "Plates", category: "Section", categories: "Sections", addItem: "Add a plate", addCategory: "Add a section", featured: "crowd favourites", featuredMax: 3 };

function restaurantModule(draft: Content) { return (draft.modules.restaurant ??= { version: 1 }); }
function copyText(content: Content, key: string, fallback = ""): string { return content.modules.restaurant?.rendererCopy?.[key] ?? fallback; }
function setCopy(draft: Content, key: string, value: string) {
  const module = restaurantModule(draft);
  module.rendererCopy = { ...module.rendererCopy };
  if (value.trim()) module.rendererCopy[key] = value; else delete module.rendererCopy[key];
}
const visible = (content: Content, key: string) => !readStudioSettings(content).hidden.includes(key);
const media = (choice: { url: string; alt: string } | null): Media => choice ? { url: choice.url, alt: choice.alt } : undefined;
function setAction(target: { primaryAction?: { label: string; href: string }; secondaryAction?: { label: string; href: string }; action?: { label: string; href: string } }, key: "primaryAction" | "secondaryAction" | "action", label: string, fallbackHref: string) {
  if (!label.trim()) { delete target[key]; return; }
  target[key] = { label, href: target[key]?.href ?? fallbackHref };
}
const linkOptions = [["/menu", "The menu"], ["/about", "About page"], ["/gallery", "Gallery page"], ["/team", "Team page"], ["/contact", "Contact page"]] as const;
function LinkSelect({ label, value, onChange }: { label: string; value?: string; onChange: (value: string) => void }) {
  return <label className="ts-field"><span>{label}</span><select value={value ?? "/menu"} onChange={(event) => onChange(event.target.value)}>{linkOptions.map(([href, name]) => <option key={href} value={href}>{name}</option>)}{value && !linkOptions.some(([href]) => href === value) && <option value={value}>{value}</option>}</select></label>;
}

export function renderRestaurantView(view: string, api: Api) {
  switch (view) {
    case "welcome": return <Welcome api={api} />;
    case "menu": return <MenuBoard api={api} />;
    case "signatures": return <Signatures api={api} />;
    case "house": return <House api={api} />;
    case "gallery": return <Gallery api={api} />;
    case "guests": return <Guests api={api} />;
    case "visit": return <Visit api={api} />;
    default: return <Details api={api} />;
  }
}

/* ---------- welcome ---------- */
function Welcome({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const luxury = luxuryOf(api);
  const hero = content.hero ?? {};
  const setHero = (mutate: (target: NonNullable<Content["hero"]>) => void) => edit((draft) => { draft.hero ??= {}; mutate(draft.hero); });
  return <>
    <Group title="Name & line" hint="The name appears in the header, the footer and search results.">
      <Text label="Restaurant name" value={content.identity.name} max={200} serif required onChange={(value) => edit((draft) => { draft.identity.name = value; })} />
      <Text label="Tagline" value={content.identity.tagline} max={300} onChange={(value) => edit((draft) => { draft.identity.tagline = optionalText(value); })} />
      <Text label={luxury ? "Small line above the headline" : "Eyebrow over the headline"} value={content.modules.restaurant?.heroEyebrow} max={160} placeholder={luxury ? "Seasonal tasting menus · Addis Ababa" : "GOOD FOOD, GOOD PEOPLE"} onChange={(value) => edit((draft) => { restaurantModule(draft).heroEyebrow = optionalText(value); })} />
    </Group>
    <Group title="Headline">
      <Text label="Headline" value={hero.title} area rows={2} max={240} serif onChange={(value) => setHero((target) => { target.title = optionalText(value); })} />
      <Text label="Welcome text" value={hero.text} area rows={3} max={2000} onChange={(value) => setHero((target) => { target.text = optionalText(value); })} />
    </Group>
    <Group title="Buttons" hint="Leave a label empty to use the template’s wording.">
      <div className="ts-two">
        <Text label="Main button" value={hero.primaryAction?.label} max={80} onChange={(value) => setHero((target) => setAction(target, "primaryAction", value, "/menu"))} />
        {hero.primaryAction ? <LinkSelect label="It opens" value={hero.primaryAction.href} onChange={(href) => setHero((target) => { if (target.primaryAction) target.primaryAction.href = href; })} /> : <span />}
      </div>
      {luxury ? <Text label="Second button" value={copyText(content, "home.hero.secondary")} max={80} placeholder="Find us" onChange={(value) => edit((draft) => setCopy(draft, "home.hero.secondary", value))} />
        : <div className="ts-two">
          <Text label="Second button" value={hero.secondaryAction?.label} max={80} onChange={(value) => setHero((target) => setAction(target, "secondaryAction", value, "/about"))} />
          {hero.secondaryAction ? <LinkSelect label="It opens" value={hero.secondaryAction.href} onChange={(href) => setHero((target) => { if (target.secondaryAction) target.secondaryAction.href = href; })} /> : <span />}
        </div>}
    </Group>
    <Group title={luxury ? "The plate" : "The big photo"}>
      <Photo label={luxury ? "Welcome photograph" : "Hero photo"} note={luxury ? "Set on a round plate beside the headline, with the stamp." : "The large photo on the right of the headline."} url={hero.image?.url} alt={hero.image?.alt} host={host}
        onPick={() => pick({ title: "Welcome photograph", current: hero.image?.url, alt: hero.image?.alt, removable: true, apply: (choice) => setHero((target) => { target.image = media(choice); }) })} />
      {luxury ? <>
        <Text label="Handwritten note" value={copyText(content, "home.hero.note")} max={60} placeholder="take your time" onChange={(value) => edit((draft) => setCopy(draft, "home.hero.note", value))} />
        <Text label="Round stamp text" value={copyText(content, "home.hero.stamp")} max={40} hint="Runs around the circular stamp. Short phrases read best." onChange={(value) => edit((draft) => setCopy(draft, "home.hero.stamp", value))} />
      </> : <>
        <Text label="Photo caption" value={content.modules.restaurant?.heroImageCaption} max={200} placeholder="Market to table, every day" onChange={(value) => edit((draft) => { restaurantModule(draft).heroImageCaption = optionalText(value); })} />
        <Text label="Stamp" value={copyText(content, "hero.stamp")} max={30} placeholder="OPEN TABLE" hint="Two short words work best." onChange={(value) => edit((draft) => setCopy(draft, "hero.stamp", value))} />
      </>}
    </Group>
    {luxury && <Group title="Hours strip" hint="A thin line of hours, address and phone under the welcome.">
      <VisibilitySwitch label="Hours strip" on={visible(content, "info")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "info", !on))} />
    </Group>}
  </>;
}

/* ---------- menu ---------- */
function MenuBoard({ api }: { api: Api }) {
  const { content, edit } = api;
  const w = words(api);
  const categories = content.modules.menu?.categories ?? [];
  const menu = (draft: Content) => (draft.modules.menu ??= { version: 1, categories: [] });
  const luxury = luxuryOf(api);
  return <>
    <Group title="Menu page">
      <Text label={luxury ? "Menu page title" : "Board headline"} value={copyText(content, "menu.title")} max={200} serif onChange={(value) => edit((draft) => setCopy(draft, "menu.title", value))} />
      <Text label="A line under it" value={copyText(content, "menu.description")} area rows={2} max={500} onChange={(value) => edit((draft) => setCopy(draft, "menu.description", value))} />
      <Text label={luxury ? "Note at the foot of the menu" : "Callout beside the menu"} value={copyText(content, luxury ? "menu.note" : "menu.callout")} area rows={2} max={500} onChange={(value) => edit((draft) => setCopy(draft, luxury ? "menu.note" : "menu.callout", value))} />
    </Group>
    <Group title={`${w.categories} & ${w.items.toLowerCase()}`} hint={`Drag a ${w.item.toLowerCase()} by its handle, or use the arrows, to change its place.`} className="cs-list">
      {categories.length === 0 && <p className="ts-empty">No {w.categories.toLowerCase()} yet. Add one to start the menu.</p>}
      {categories.map((category, ci) => <CategoryBlock key={category.id} api={api} category={category} ci={ci} count={categories.length} />)}
      <button type="button" className="ts-add ts-add--category" disabled={categories.length >= 30} onClick={() => edit((draft) => { menu(draft).categories.push({ id: studioId("course"), name: `New ${w.category.toLowerCase()}`, items: [] }); })}><Plus size={16} aria-hidden="true" />{w.addCategory}</button>
    </Group>
  </>;
}

function CategoryBlock({ api, category, ci, count }: { api: Api; category: Category; ci: number; count: number }) {
  const { edit, host, open, setOpen, content } = api;
  const w = words(api);
  const categories = (draft: Content) => draft.modules.menu!.categories;
  const drag = useDragReorder((from, to) => edit((draft) => { moveInArray(categories(draft)[ci]!.items, from, to); }));
  const featured = readStudioSettings(content).featured;
  return <section className="ts-category" aria-label={`${category.name} ${w.category.toLowerCase()}`}>
    <header className="ts-category-head">
      <label className="ts-plaque"><span className="ts-sr">{w.category} name</span><input value={category.name} maxLength={120} onChange={(event) => { const value = event.target.value; edit((draft) => { categories(draft)[ci]!.name = value; }); }} /></label>
      <span className="ts-tools">
        <IconButton label={`Move ${category.name} up`} disabled={ci === 0} onClick={() => edit((draft) => { moveInArray(categories(draft), ci, ci - 1); })}><ArrowUp size={15} aria-hidden="true" /></IconButton>
        <IconButton label={`Move ${category.name} down`} disabled={ci === count - 1} onClick={() => edit((draft) => { moveInArray(categories(draft), ci, ci + 1); })}><ArrowDown size={15} aria-hidden="true" /></IconButton>
        <IconButton danger label={`Delete the ${category.name} ${w.category.toLowerCase()}`} onClick={() => { if (window.confirm(`Delete “${category.name}” and its ${category.items.length} ${w.items.toLowerCase()}?`)) edit((draft) => { categories(draft).splice(ci, 1); }); }}><Trash2 size={15} aria-hidden="true" /></IconButton>
      </span>
    </header>
    <input className="ts-category-desc" value={category.description ?? ""} maxLength={500} placeholder={`A line about this ${w.category.toLowerCase()}`} aria-label={`Description of ${category.name}`} onChange={(event) => { const value = event.target.value; edit((draft) => { categories(draft)[ci]!.description = optionalText(value); }); }} />
    <ol className="ts-rows">{category.items.map((item, ii) => {
      const key = `${category.id}/${item.id}`;
      const isOpen = open === key;
      const star = featured.includes(key);
      return <li key={item.id} className={`ts-row-wrap${isOpen ? " is-open" : ""}`}>
        <div className={`ts-row${drag.over === ii ? " is-over" : ""}${star ? " is-featured" : ""}`} {...drag.props(ii)}>
          <span className="ts-grip" title="Drag to reorder" aria-hidden="true"><GripVertical size={16} /></span>
          <button type="button" className="ts-row-main" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : key)}>
            <span className="ts-row-thumb">{item.image?.url ? <img src={host.media.resolve(item.image.url)} alt="" /> : <span>{item.name.charAt(0) || "?"}</span>}</span>
            <span className="ts-row-txt"><b>{item.name || `Unnamed ${w.item.toLowerCase()}`}</b><small>{item.description || "No description yet"}</small></span>
            {star && <Star size={15} className="ts-row-star" aria-label="Featured" />}
            <span className="ts-price">{item.price || "—"}</span>
          </button>
          <span className="ts-tools ts-row-tools">
            <IconButton label={`Move ${item.name} up`} disabled={ii === 0} onClick={() => edit((draft) => { moveInArray(categories(draft)[ci]!.items, ii, ii - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
            <IconButton label={`Move ${item.name} down`} disabled={ii === category.items.length - 1} onClick={() => edit((draft) => { moveInArray(categories(draft)[ci]!.items, ii, ii + 1); })}><ArrowDown size={14} aria-hidden="true" /></IconButton>
          </span>
        </div>
        {isOpen && <DishCard api={api} ci={ci} ii={ii} />}
      </li>;
    })}</ol>
    <button type="button" className="ts-add" disabled={category.items.length >= 100} onClick={() => { const id = studioId("dish"); edit((draft) => { categories(draft)[ci]!.items.push({ id, name: `New ${w.item.toLowerCase()}` }); }); setOpen(`${category.id}/${id}`); }}><Plus size={16} aria-hidden="true" />{w.addItem} to {category.name}</button>
  </section>;
}

function DishCard({ api, ci, ii }: { api: Api; ci: number; ii: number }) {
  const { content, edit, pick, host, setOpen } = api;
  const w = words(api);
  const categories = content.modules.menu!.categories;
  const category = categories[ci]!;
  const item = category.items[ii]!;
  const key = `${category.id}/${item.id}`;
  const featured = readStudioSettings(content).featured.includes(key);
  const set = (mutate: (target: typeof item) => void) => edit((draft) => { mutate(draft.modules.menu!.categories[ci]!.items[ii]!); });
  return <div className="ts-tag" aria-label={`Edit ${item.name}`}>
    <div className="ts-tag-grid">
      <div className="ts-tag-photo">
        <button type="button" className="ts-tag-plate" onClick={() => pick({ title: `A photo for ${item.name}`, current: item.image?.url, alt: item.image?.alt, removable: true, apply: (choice) => set((target) => { target.image = media(choice); }) })} aria-label={`${item.image?.url ? "Replace" : "Add"} the photo of ${item.name}`}>
          {item.image?.url ? <img src={host.media.resolve(item.image.url)} alt="" /> : <span className="ts-empty-photo"><ImagePlus size={22} aria-hidden="true" /></span>}
        </button>
        {item.image?.url && <button type="button" className="ts-btn ts-btn--sm ts-btn--quiet" onClick={() => set((target) => { delete target.image; })}>Remove photo</button>}
      </div>
      <div className="ts-tag-fields">
        <Text label="Name" value={item.name} max={120} serif required onChange={(value) => set((target) => { target.name = value; })} />
        <Text label="Description" value={item.description} area rows={2} max={500} onChange={(value) => set((target) => { target.description = optionalText(value); })} />
        <div className="ts-two">
          <Text label="Price" value={item.price} max={80} placeholder={luxuryOf(api) ? "e.g. 950 or ETB 950" : "e.g. 450"} hint="Numbers show as a price; any other text shows exactly as written." onChange={(value) => set((target) => { target.price = optionalText(value.trimStart()); })} />
          <label className="ts-field"><span>{w.category}</span><select value={ci} onChange={(event) => {
            const to = Number(event.target.value); if (to === ci || !categories[to]) return;
            const targetCategory = categories[to]!;
            edit((draft) => {
              const list = draft.modules.menu!.categories;
              const [moved] = list[ci]!.items.splice(ii, 1);
              if (!moved) return;
              list[to]!.items.push(moved);
              writeStudioSettings(draft, (settings) => { settings.featured = settings.featured.map((entry) => entry === key ? `${targetCategory.id}/${moved.id}` : entry); });
            });
            setOpen(`${targetCategory.id}/${item.id}`);
          }}>{categories.map((entry, index) => <option key={entry.id} value={index}>{entry.name}</option>)}</select></label>
        </div>
        <Check label={<><Star size={14} aria-hidden="true" />Feature on the homepage</>} checked={featured} onChange={(on) => edit((draft) => writeStudioSettings(draft, (settings) => { settings.featured = on ? [...settings.featured, key] : settings.featured.filter((entry) => entry !== key); }))} />
      </div>
    </div>
    <footer className="ts-tag-foot">
      <button type="button" className="ts-btn ts-btn--danger" onClick={() => { if (window.confirm(`Delete “${item.name}”?`)) { edit((draft) => { draft.modules.menu!.categories[ci]!.items.splice(ii, 1); writeStudioSettings(draft, (settings) => { settings.featured = settings.featured.filter((entry) => entry !== key); }); }); setOpen(undefined); } }}><Trash2 size={14} aria-hidden="true" />Delete {w.item.toLowerCase()}</button>
      <span className="ts-gap" />
      <button type="button" className="ts-btn ts-btn--dark" onClick={() => setOpen(undefined)}><CheckIcon size={14} aria-hidden="true" />Done</button>
    </footer>
  </div>;
}

/* ---------- featured dishes ---------- */
function Signatures({ api }: { api: Api }) {
  const { content, edit, host, go, setOpen } = api;
  const w = words(api);
  const luxury = luxuryOf(api);
  const entries = (content.modules.menu?.categories ?? []).flatMap((category) => category.items.map((item) => ({ key: `${category.id}/${item.id}`, category, item })));
  const featured = readStudioSettings(content).featured.map((key) => entries.find((entry) => entry.key === key)).filter((entry): entry is (typeof entries)[number] => Boolean(entry));
  const fallback = entries.slice(0, w.featuredMax);
  const shown = featured.length ? featured : fallback;
  const numerals = ["I", "II", "III", "IV"];
  return <>
    <VisibilitySwitch label={luxury ? "Signature dishes" : "Crowd favourites"} on={visible(content, "featured")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "featured", !on))} />
    <Group title="Heading">
      <Text label="Small line" value={copyText(content, "home.featured.kicker")} max={120} onChange={(value) => edit((draft) => setCopy(draft, "home.featured.kicker", value))} />
      <Text label="Heading" value={content.modules.restaurant?.menuHeading} max={200} serif onChange={(value) => edit((draft) => { restaurantModule(draft).menuHeading = optionalText(value); })} />
    </Group>
    <Group title="On the homepage" hint={featured.length ? `Shown in this order. Up to ${w.featuredMax} appear.` : `Nothing chosen yet, so the first ${w.featuredMax} ${w.items.toLowerCase()} on the menu are shown.`} className="cs-featured">
      <ol className="ts-slots">{Array.from({ length: w.featuredMax }, (_, n) => {
        const entry = shown[n];
        if (!entry) return <li key={n} className="ts-slot is-empty"><span className="ts-slot-no">{numerals[n]}</span><span className="ts-slot-thumb"><span>?</span></span><span className="ts-slot-txt"><b>An empty place</b><small>Choose from the menu below.</small></span></li>;
        return <li key={entry.key} className={`ts-slot${featured.length ? "" : " is-auto"}`}>
          <span className="ts-slot-no">{numerals[n]}</span>
          <span className="ts-slot-thumb">{entry.item.image?.url ? <img src={host.media.resolve(entry.item.image.url)} alt="" /> : <span>{entry.item.name.charAt(0)}</span>}</span>
          <span className="ts-slot-txt"><b>{entry.item.name}</b><small>{entry.category.name}{entry.item.price ? ` · ${entry.item.price}` : ""}</small><button type="button" className="ts-textlink" onClick={() => { go("menu"); setOpen(entry.key); }}>Edit {w.item.toLowerCase()}</button></span>
          {featured.length > 0 && <span className="ts-tools">
            <IconButton label="Show earlier" disabled={n === 0} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { moveInArray(settings.featured, settings.featured.indexOf(entry.key), settings.featured.indexOf(featured[n - 1]!.key)); }))}><ArrowUp size={14} aria-hidden="true" /></IconButton>
            <IconButton label="Show later" disabled={n >= featured.length - 1} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { moveInArray(settings.featured, settings.featured.indexOf(entry.key), settings.featured.indexOf(featured[n + 1]!.key)); }))}><ArrowDown size={14} aria-hidden="true" /></IconButton>
            <IconButton label={`Stop featuring ${entry.item.name}`} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { settings.featured = settings.featured.filter((key) => key !== entry.key); }))}><X size={14} aria-hidden="true" /></IconButton>
          </span>}
        </li>;
      })}</ol>
      {featured.length > w.featuredMax && <p className="ts-warn">{featured.length} {w.items.toLowerCase()} are featured; only the first {w.featuredMax} show.</p>}
    </Group>
    <Group title="Choose from the menu" hint={`Click to feature a ${w.item.toLowerCase()}; click again to remove it.`}>
      {entries.length === 0 ? <p className="ts-empty">The menu is empty. Add {w.items.toLowerCase()} first.</p> :
        <div className="ts-chips">{entries.map((entry) => { const on = featured.some((item) => item.key === entry.key); return <button type="button" key={entry.key} className="ts-chip" aria-pressed={on} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { settings.featured = on ? settings.featured.filter((key) => key !== entry.key) : [...settings.featured, entry.key]; }))}>
          <span className="ts-chip-thumb">{entry.item.image?.url ? <img src={host.media.resolve(entry.item.image.url)} alt="" /> : entry.item.name.charAt(0)}</span><span className="ts-chip-txt">{entry.item.name}<small>{entry.category.name}</small></span>{on && <Star size={14} aria-hidden="true" />}
        </button>; })}</div>}
    </Group>
  </>;
}

/* ---------- the house: introduction, story, team ---------- */
function House({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const luxury = luxuryOf(api);
  const intro = content.introduction ?? {};
  const setIntro = (mutate: (target: NonNullable<Content["introduction"]>) => void) => edit((draft) => { draft.introduction ??= {}; mutate(draft.introduction); });
  const members = content.modules.team?.members ?? [];
  const team = (draft: Content) => (draft.modules.team ??= { version: 1, members: [] });
  const [openMember, setOpenMember] = useState<string>();
  return <>
    <VisibilitySwitch label="Introduction" on={visible(content, "intro")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "intro", !on))} />
    <Group title="Introduction">
      <Text label="Small line" value={content.modules.restaurant?.introductionEyebrow} max={160} placeholder={luxury ? "A thoughtful kind of welcome" : "A NEIGHBORHOOD KITCHEN"} onChange={(value) => edit((draft) => { restaurantModule(draft).introductionEyebrow = optionalText(value); })} />
      <Text label="Heading" value={intro.title} max={200} serif onChange={(value) => setIntro((target) => { target.title = optionalText(value); })} />
      <Text label="Introduction" value={intro.body} area rows={5} max={5000} onChange={(value) => setIntro((target) => { target.body = optionalText(value); })} />
      <Text label="Link label" value={intro.action?.label} max={80} placeholder="Our story" onChange={(value) => setIntro((target) => setAction(target, "action", value, "/about"))} />
      <Photo label="Introduction photo" url={intro.image?.url} alt={intro.image?.alt} host={host} onPick={() => pick({ title: "Introduction photo", current: intro.image?.url, alt: intro.image?.alt, removable: true, apply: (choice) => setIntro((target) => { target.image = media(choice); }) })} />
    </Group>
    <VisibilitySwitch label={luxury ? "Kitchen story" : "Kitchen & crew"} on={visible(content, "story")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "story", !on))} />
    <Group title={luxury ? "The kitchen’s story" : "The crew block"} hint="Shown on the homepage with the first person below.">
      <Text label="Small line" value={copyText(content, "home.chef.kicker")} max={120} onChange={(value) => edit((draft) => setCopy(draft, "home.chef.kicker", value))} />
      <Text label="Heading" value={copyText(content, "home.chef.title")} max={200} serif onChange={(value) => edit((draft) => setCopy(draft, "home.chef.title", value))} />
      {!luxury && <Text label="About page story" value={copyText(content, "about.story.body")} area rows={4} max={2000} onChange={(value) => edit((draft) => setCopy(draft, "about.story.body", value))} />}
      {luxury && <Text label="About page text" value={copyText(content, "about.body")} area rows={4} max={2000} onChange={(value) => edit((draft) => setCopy(draft, "about.body", value))} />}
    </Group>
    <Group title="The people" hint="Chefs, hosts and makers. The first person leads the homepage story." className="cs-people">
      <ol className="cs-cards">{members.map((member, index) => {
        const isOpen = openMember === member.id;
        return <li key={member.id} className={`cs-card${isOpen ? " is-open" : ""}`}>
          <div className="cs-card-row">
            <button type="button" className="cs-card-main" aria-expanded={isOpen} onClick={() => setOpenMember(isOpen ? undefined : member.id)}>
              <span className="ts-row-thumb">{member.image?.url ? <img src={host.media.resolve(member.image.url)} alt="" /> : <span>{member.name.charAt(0)}</span>}</span>
              <span className="ts-row-txt"><b>{member.name}</b><small>{member.role || "No role yet"}</small></span>
            </button>
            <span className="ts-tools">
              <IconButton label={`Move ${member.name} up`} disabled={index === 0} onClick={() => edit((draft) => { moveInArray(team(draft).members, index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
              <IconButton label={`Move ${member.name} down`} disabled={index === members.length - 1} onClick={() => edit((draft) => { moveInArray(team(draft).members, index, index + 1); })}><ArrowDown size={14} aria-hidden="true" /></IconButton>
              <IconButton danger label={`Remove ${member.name}`} onClick={() => { if (window.confirm(`Remove ${member.name}?`)) edit((draft) => { team(draft).members.splice(index, 1); }); }}><Trash2 size={14} aria-hidden="true" /></IconButton>
            </span>
          </div>
          {isOpen && <div className="cs-card-body">
            <div className="ts-two">
              <Text label="Name" value={member.name} max={160} required onChange={(value) => edit((draft) => { team(draft).members[index]!.name = value; })} />
              <Text label="Role" value={member.role} max={120} onChange={(value) => edit((draft) => { team(draft).members[index]!.role = optionalText(value); })} />
            </div>
            <Text label="Biography" value={member.biography} area rows={4} max={1500} onChange={(value) => edit((draft) => { team(draft).members[index]!.biography = optionalText(value); })} />
            <Photo label="Portrait" url={member.image?.url} alt={member.image?.alt} host={host} compact onPick={() => pick({ title: `Portrait of ${member.name}`, current: member.image?.url, alt: member.image?.alt, removable: true, apply: (choice) => edit((draft) => { team(draft).members[index]!.image = media(choice); }) })} />
          </div>}
        </li>;
      })}</ol>
      <button type="button" className="ts-add" disabled={members.length >= 100} onClick={() => { const id = studioId("person"); edit((draft) => { team(draft).members.push({ id, name: "New person" }); }); setOpenMember(id); }}><Plus size={16} aria-hidden="true" />Add a person</button>
    </Group>
  </>;
}

/* ---------- gallery ---------- */
function Gallery({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const luxury = luxuryOf(api);
  const images = content.gallery ?? [];
  const drag = useDragReorder((from, to) => edit((draft) => { moveInArray(draft.gallery ??= [], from, to); }));
  return <>
    <VisibilitySwitch label={luxury ? "The room" : "Gallery"} on={visible(content, "gallery")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "gallery", !on))} where="homepage and navigation" />
    <Group title="Heading">
      <Text label="Small line" value={copyText(content, "home.gallery.kicker")} max={120} onChange={(value) => edit((draft) => setCopy(draft, "home.gallery.kicker", value))} />
      <Text label="Heading" value={copyText(content, "home.gallery.title")} max={200} serif onChange={(value) => edit((draft) => setCopy(draft, "home.gallery.title", value))} />
    </Group>
    <Group title="Photographs" hint={`Drag a photo, or use the arrows, to change the order. The homepage shows the first ${luxury ? "five" : "three"}.`}>
      <div className="ts-gallery cs-gallery">{images.map((image, index) => <figure key={`${image.url}-${index}`} className={`ts-gframe${drag.over === index ? " is-over" : ""}`} {...drag.props(index)}>
        <button type="button" className="ts-gimg" onClick={() => pick({ title: `Photo ${index + 1}`, current: image.url, alt: image.alt, apply: (choice) => edit((draft) => { if (choice) draft.gallery![index] = { ...draft.gallery![index]!, url: choice.url, alt: choice.alt }; }) })} aria-label={`Replace photo ${index + 1}`}><img src={host.media.resolve(image.url)} alt="" /><span className="ts-gimg-hint"><ImagePlus size={13} aria-hidden="true" />Replace</span></button>
        <input value={image.caption ?? ""} maxLength={300} placeholder="Caption" aria-label={`Caption for photo ${index + 1}`} onChange={(event) => { const value = event.target.value; edit((draft) => { draft.gallery![index]!.caption = optionalText(value); }); }} />
        <div className="ts-gtools"><span className="ts-gno">{index + 1}</span>
          <IconButton label="Move earlier" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(draft.gallery!, index, index - 1); })}><ArrowLeft size={14} aria-hidden="true" /></IconButton>
          <IconButton label="Move later" disabled={index === images.length - 1} onClick={() => edit((draft) => { moveInArray(draft.gallery!, index, index + 1); })}><ArrowRight size={14} aria-hidden="true" /></IconButton>
          <span className="ts-gap" />
          <IconButton danger label={`Remove photo ${index + 1}`} onClick={() => { if (window.confirm(`Remove photo ${index + 1}?`)) edit((draft) => { draft.gallery!.splice(index, 1); }); }}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </div>
      </figure>)}
        {images.length < 200 && <button type="button" className="ts-gframe ts-gframe--add" onClick={() => pick({ title: "Add a photo", apply: (choice) => { if (choice) edit((draft) => { (draft.gallery ??= []).push({ url: choice.url, alt: choice.alt }); }); } })}><Plus size={22} aria-hidden="true" /><span>Add a photo</span></button>}
      </div>
    </Group>
  </>;
}

/* ---------- guests' words ---------- */
function Guests({ api }: { api: Api }) {
  const { content, edit } = api;
  const items = content.modules.testimonials?.items ?? [];
  const list = (draft: Content) => (draft.modules.testimonials ??= { version: 1, items: [] }).items;
  return <>
    <VisibilitySwitch label="Guests’ words" on={visible(content, "reviews")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "reviews", !on))} />
    <Group title="Heading">
      <Text label="Heading" value={copyText(content, "testimonials.title")} max={200} serif onChange={(value) => edit((draft) => setCopy(draft, "testimonials.title", value))} />
    </Group>
    <Group title="Quotations" hint="Keep each one short: a sentence or two reads best.">
      <ol className="cs-quotes">{items.map((item, index) => <li key={item.id} className="cs-quote">
        <Text label={`Quote ${index + 1}`} value={item.quote} area rows={3} max={2000} required onChange={(value) => edit((draft) => { list(draft)[index]!.quote = value; })} />
        <div className="ts-two">
          <Text label="Who said it" value={item.author} max={160} required onChange={(value) => edit((draft) => { list(draft)[index]!.author = value; })} />
          <Text label="Where from (optional)" value={item.attribution} max={160} onChange={(value) => edit((draft) => { list(draft)[index]!.attribution = optionalText(value); })} />
        </div>
        <span className="ts-tools cs-quote-tools">
          <IconButton label="Move up" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(list(draft), index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
          <IconButton label="Move down" disabled={index === items.length - 1} onClick={() => edit((draft) => { moveInArray(list(draft), index, index + 1); })}><ArrowDown size={14} aria-hidden="true" /></IconButton>
          <IconButton danger label={`Remove quote ${index + 1}`} onClick={() => edit((draft) => { list(draft).splice(index, 1); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" disabled={items.length >= 100} onClick={() => edit((draft) => { list(draft).push({ id: studioId("quote"), quote: "A wonderful evening.", author: "A guest" }); })}><Plus size={16} aria-hidden="true" />Add a quotation</button>
    </Group>
  </>;
}

/* ---------- hours & visit ---------- */
function Visit({ api }: { api: Api }) {
  const { content, edit } = api;
  const luxury = luxuryOf(api);
  const contact = content.contact ?? {};
  const hours = contact.hours ?? [];
  const setContact = (mutate: (target: NonNullable<Content["contact"]>) => void) => edit((draft) => { draft.contact ??= {}; mutate(draft.contact); });
  const headerAction = content.modules.restaurant?.headerAction;
  return <>
    <VisibilitySwitch label={luxury ? "Visit block" : "Come-through banner"} on={visible(content, "visit")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "visit", !on))} />
    <Group title="Opening hours" hint="One line per stretch of days, written the way guests read it." className="cs-hours">
      <ol className="cs-hours-list">{hours.map((entry, index) => <li key={index} className="cs-hours-row">
        <input value={entry.label} maxLength={80} aria-label={`Days, line ${index + 1}`} placeholder="Tuesday – Saturday" onChange={(event) => { const value = event.target.value; setContact((target) => { target.hours![index]!.label = value; }); }} />
        <input value={entry.value} maxLength={120} aria-label={`Hours, line ${index + 1}`} placeholder="6 pm – late" onChange={(event) => { const value = event.target.value; setContact((target) => { target.hours![index]!.value = value; }); }} />
        <span className="ts-tools">
          <IconButton label="Move up" disabled={index === 0} onClick={() => setContact((target) => { moveInArray(target.hours!, index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
          <IconButton danger label={`Remove line ${index + 1}`} onClick={() => setContact((target) => { target.hours!.splice(index, 1); if (!target.hours!.length) delete target.hours; })}><X size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" disabled={hours.length >= 30} onClick={() => setContact((target) => { (target.hours ??= []).push({ label: "Days", value: "Hours" }); })}><Plus size={16} aria-hidden="true" />Add a line of hours</button>
    </Group>
    <Group title="Address & contact">
      <Text label="Address" value={contact.address} area rows={2} max={1000} onChange={(value) => setContact((target) => { target.address = optionalText(value); })} />
      <div className="ts-two">
        <Text label="Phone" type="tel" value={contact.phone} max={60} onChange={(value) => setContact((target) => { target.phone = optionalText(value); })} />
        <Text label="Email" type="email" value={contact.email} max={254} hint="Leave empty if guests should call." onChange={(value) => setContact((target) => { target.email = optionalText(value.trim()); })} />
      </div>
    </Group>
    <Group title={luxury ? "Reservation button" : "Header button"} hint="The button at the right of the header.">
      <div className="ts-two">
        <Text label="Label" value={headerAction?.label} max={80} placeholder={luxury ? "Plan a visit" : "Come through"} onChange={(value) => edit((draft) => { const module = restaurantModule(draft); if (!value.trim()) delete module.headerAction; else module.headerAction = { label: value, href: module.headerAction?.href ?? "/contact" }; })} />
        <Text label="Link (page or web address)" value={headerAction?.href} max={2048} placeholder="/contact" hint="Use /contact, or a booking link such as https://…" onChange={(value) => edit((draft) => { const module = restaurantModule(draft); if (module.headerAction && value.trim()) module.headerAction.href = value.trim(); })} />
      </div>
    </Group>
    <Group title="Wording">
      <Text label={luxury ? "Visit heading" : "Banner heading"} value={copyText(content, luxury ? "home.visit.title" : "home.splash.title")} max={200} serif onChange={(value) => edit((draft) => setCopy(draft, luxury ? "home.visit.title" : "home.splash.title", value))} />
      <Text label="Small line" value={copyText(content, luxury ? "home.visit.kicker" : "home.splash.kicker")} max={120} onChange={(value) => edit((draft) => setCopy(draft, luxury ? "home.visit.kicker" : "home.splash.kicker", value))} />
    </Group>
  </>;
}

/* ---------- site details ---------- */
function Details({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const luxury = luxuryOf(api);
  const restaurant = content.modules.restaurant;
  const appearance = restaurant?.appearance ?? createRestaurantAppearanceDefaults(luxury ? "luxury" : "modern");
  const setAppearance = (mutate: (target: NonNullable<NonNullable<Content["modules"]["restaurant"]>["appearance"]>) => void) => edit((draft) => {
    const module = restaurantModule(draft);
    module.appearance = structuredClone(module.appearance ?? createRestaurantAppearanceDefaults(luxury ? "luxury" : "modern"));
    mutate(module.appearance);
  });
  const colours: Array<[keyof typeof appearance.palette, string]> = [["primary", "Signature colour"], ["accent", "Second colour"], ["background", "Page background"], ["surface", "Cards & panels"], ["text", "Text"], ["mutedText", "Quiet text"]];
  return <>
    <Group title="Logo" hint="Shown in the header beside the name.">
      <Photo label="Logo" url={content.identity.logo?.url} alt={content.identity.logo?.alt} host={host} onPick={() => pick({ title: "Logo", intro: "A square PNG with a transparent background works best.", current: content.identity.logo?.url, alt: content.identity.logo?.alt, removable: true, apply: (choice) => edit((draft) => { draft.identity.logo = media(choice); }) })} />
      {!luxury && <Text label="Line under the name" value={restaurant?.brandDescriptor} max={120} placeholder="KITCHEN · BAR · PEOPLE" onChange={(value) => edit((draft) => { restaurantModule(draft).brandDescriptor = optionalText(value); })} />}
    </Group>
    <Group title="Colours & spacing" hint="Applied across the whole website.">
      <div className="cs-swatches">{colours.map(([key, label]) => <label key={key} className="cs-swatch"><input type="color" value={appearance.palette[key]} onChange={(event) => { const value = event.target.value; setAppearance((target) => { target.palette[key] = value; }); }} /><span>{label}<small>{appearance.palette[key].toUpperCase()}</small></span></label>)}</div>
      <div className="ts-field"><span>Breathing room between sections</span>
        <div className="ts-seg ts-seg--field" role="radiogroup" aria-label="Section spacing">{(["compact", "standard", "spacious"] as const).map((value) => <button type="button" role="radio" key={value} aria-checked={appearance.sectionSpacing === value} aria-pressed={appearance.sectionSpacing === value} onClick={() => setAppearance((target) => { target.sectionSpacing = value; })}><span>{value === "compact" ? "Compact" : value === "standard" ? "Standard" : "Spacious"}</span></button>)}</div>
      </div>
      <button type="button" className="ts-btn ts-btn--sm" onClick={() => edit((draft) => { const module = restaurantModule(draft); const defaults = createRestaurantAppearanceDefaults(luxury ? "luxury" : "modern"); module.appearance = { ...defaults, sectionSpacing: module.appearance?.sectionSpacing ?? defaults.sectionSpacing }; })}>Restore the template’s colours</button>
      <Check label="Turn off animations on the website" checked={content.settings?.disableAnimations ?? false} onChange={(disableAnimations) => edit((draft) => { draft.settings = { ...draft.settings, disableAnimations }; })} />
    </Group>
    <Group title="Search & sharing" hint="How the website appears in search results and when its link is shared.">
      <Text label="Page title" value={content.seo.title} max={200} onChange={(value) => edit((draft) => { draft.seo.title = optionalText(value); })} />
      <Text label="Search description" value={content.seo.description} area rows={3} max={500} onChange={(value) => edit((draft) => { draft.seo.description = optionalText(value); })} />
      <Photo label="Sharing image" note="Shown when the link is shared in messages and on social media." url={content.seo.socialImage?.url} alt={content.seo.socialImage?.alt} host={host} onPick={() => pick({ title: "Sharing image", intro: "A wide photo (about 1200 × 630) works best.", current: content.seo.socialImage?.url, alt: content.seo.socialImage?.alt, removable: true, apply: (choice) => edit((draft) => { draft.seo.socialImage = media(choice); }) })} />
    </Group>
    <Group title="Footer">
      <Text label="Footer line" value={restaurant?.footerDescription} area rows={2} max={1000} onChange={(value) => edit((draft) => { restaurantModule(draft).footerDescription = optionalText(value); })} />
      <Text label="Small print" value={restaurant?.copyrightText} max={300} hint="{year} and {name} are filled in for you." onChange={(value) => edit((draft) => { restaurantModule(draft).copyrightText = optionalText(value); })} />
    </Group>
    {host.siteAddress && <Group title="Website"><div className="ts-field"><span>Website address</span><a className="ts-address" href={host.siteAddress} target="_blank" rel="noreferrer">{host.siteAddress}</a><small>The address is set when the website is created.</small></div></Group>}
  </>;
}
