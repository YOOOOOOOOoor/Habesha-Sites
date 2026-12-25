import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ExternalLink, LogOut, Eye, EyeOff, GripVertical, CircleHelp, ImagePlus, LoaderCircle, Monitor, Moon, PencilLine, Plus, Save, Smartphone, Star, Sun, Tablet, Trash2, X } from "lucide-react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { StudioPreview, studioDevices, type StudioDevice } from "./StudioPreview";
import { StudioImagePicker, type StudioImageChoice, type StudioLibraryImage } from "./StudioImagePicker";
import { GuidedTour } from "@/features/guidance/GuidedTour";
import { studioTourSteps, useEditorTour } from "@/features/guidance/editorTour";
import { guidance } from "@/content/guidance";
import { orderStudioSections, studioSectionAnchors, type StudioSkin, type StudioView } from "./studioSkins";
import {
  addCategory, addItem, allEntries, copyWeekdayHours, featuredEntries, menuOf, moveFeatured, moveInArray, moveItemToCategory,
  optionalText, sectionVisible, setOpeningHours, setSectionVisible, studioId, type StudioContent,
} from "./studioContent";
import "@/styles/templateStudio.css";

/** What differs between the admin (template defaults) and customer (own website) studios. */
export type StudioHost = {
  context: "admin" | "customer";
  backHref: string;
  backLabel: string;
  /** e.g. "Template defaults · new websites start here" or the website's name. */
  heading: string;
  canEdit: boolean;
  saving: boolean;
  dirty: boolean;
  error?: string;
  notice?: string;
  validationIssues?: string[];
  onSave: () => void;
  saveLabel: string;
  publish?: { available: boolean; publishing: boolean; onPublish: () => void; stateLabel: string; liveUrl?: string };
  media: { uploads: StudioLibraryImage[]; resolve: (url: string) => string; upload?: (file: File) => Promise<StudioLibraryImage>; previewBasePath?: string; maxUploadBytes?: number };
  /** Public address shown read-only under Site details (customer websites only). */
  siteAddress?: string;
  /** Extra controls for Site details that only one host has (e.g. the admin-only expiry date). */
  detailsExtras?: ReactNode;
  /** Dialogs owned by the host page (e.g. the publish confirmation), rendered inside the full-screen editor. */
  overlays?: ReactNode;
};

/**
 * The studio covers the whole window, above the admin or customer dashboard chrome. While it is open the
 * app root is made inert (not focusable, hidden from assistive tech) and the page behind does not scroll.
 * Routes are unchanged, so the browser back button and direct links keep working.
 */
function useFullScreenEditor() {
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    const html = document.documentElement;
    const previousOverflow = html.style.overflow;
    root?.setAttribute("inert", "");
    root?.setAttribute("aria-hidden", "true");
    html.style.overflow = "hidden";
    return () => { root?.removeAttribute("inert"); root?.removeAttribute("aria-hidden"); html.style.overflow = previousOverflow; };
  }, []);
}

type Update = (mutate: (draft: CafeWebsiteContentV3) => void) => void;
type PickerRequest = { title: string; intro?: string; current?: string; alt?: string; removable?: boolean; round?: boolean; apply: (choice: StudioImageChoice | null) => void };
const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function useNarrow() {
  const query = "(max-width: 900px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => { const media = window.matchMedia(query); const listen = () => setNarrow(media.matches); media.addEventListener("change", listen); return () => media.removeEventListener("change", listen); }, []);
  return narrow;
}

/* ---------- small controls ---------- */
function Text({ label, value, onChange, area, rows = 3, max, hint, serif, placeholder, required, disabled }: { label: string; value?: string; onChange: (value: string) => void; area?: boolean; rows?: number; max?: number; hint?: string; serif?: boolean; placeholder?: string; required?: boolean; disabled?: boolean }) {
  const current = value ?? "";
  const missing = required && !current.trim();
  return <label className={`ts-field${serif ? " ts-field--serif" : ""}${missing ? " is-missing" : ""}`}>
    <span>{label}{max ? <em>{current.length}/{max}</em> : null}</span>
    {area ? <textarea rows={rows} value={current} maxLength={max} placeholder={placeholder} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
      : <input type="text" value={current} maxLength={max} placeholder={placeholder} disabled={disabled} onChange={(event) => onChange(event.target.value)} />}
    {missing ? <small className="ts-field-warn">Required before saving.</small> : hint ? <small>{hint}</small> : null}
  </label>;
}

function Group({ title, hint, children, className = "" }: { title: string; hint?: string; children: ReactNode; className?: string }) {
  return <section className={`ts-group ${className}`}><header className="ts-group-h"><h2>{title}</h2>{hint && <p>{hint}</p>}</header>{children}</section>;
}

function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return <button type="button" className={`ts-icon${danger ? " ts-icon--danger" : ""}`} onClick={onClick} disabled={disabled} aria-label={label} title={label}>{children}</button>;
}

function VisibilitySwitch({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <div className={`ts-vis${on ? "" : " is-off"}`}>
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      <span className="ts-vis-track" aria-hidden="true"><i /></span>
      <span className="ts-vis-txt"><small>{label}</small>{on ? <><Eye size={14} aria-hidden="true" />Shown on the homepage</> : <><EyeOff size={14} aria-hidden="true" />Hidden from the homepage</>}</span>
    </button>
    {!on && <p className="ts-vis-note" role="note">Hidden from the homepage and its navigation. Everything below is kept; switch it back on at any time.</p>}
  </div>;
}

/** HTML5 drag reorder for list rows; arrows remain the keyboard and touch path. */
function useDragReorder(onMove: (from: number, to: number) => void) {
  const from = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return {
    over,
    props: (index: number) => ({
      draggable: true,
      onDragStart: (event: DragEvent) => { from.current = index; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(index)); },
      onDragOver: (event: DragEvent) => { if (from.current === null) return; event.preventDefault(); setOver(index); },
      onDragLeave: () => setOver((current) => (current === index ? null : current)),
      onDrop: (event: DragEvent) => { event.preventDefault(); const start = from.current; from.current = null; setOver(null); if (start !== null && start !== index) onMove(start, index); },
      onDragEnd: () => { from.current = null; setOver(null); },
    }),
  };
}

/* ---------- the studio ---------- */
export function TemplateStudio({ skin, content, update, host }: { skin: StudioSkin; content: StudioContent; update: Update; host: StudioHost }) {
  const narrow = useNarrow();
  useFullScreenEditor();
  const [view, setView] = useState<StudioView>("menu");
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [device, setDevice] = useState<StudioDevice>(() => (typeof window !== "undefined" && window.innerWidth < 900 ? "mobile" : "desktop"));
  const [mode, setMode] = useState<"light" | "dark">(content.presentation.mode === "dark" ? "dark" : "light");
  const [focusVersion, setFocusVersion] = useState(0);
  const [scale, setScale] = useState(1);
  const [picker, setPicker] = useState<PickerRequest>();
  const [openItem, setOpenItem] = useState<string>();
  const panelRef = useRef<HTMLElement>(null);
  const sections = useMemo(() => orderStudioSections(skin, content), [skin, content]);
  const section = sections.find((entry) => entry.view === view) ?? sections[0]!;
  const readOnly = !host.canEdit;
  const edit: Update = useCallback((mutate) => { if (!readOnly) update(mutate); }, [readOnly, update]);
  const go = (next: StudioView) => { setView(next); setOpenItem(undefined); setFocusVersion((value) => value + 1); panelRef.current?.scrollTo({ top: 0 }); };
  useEffect(() => { if (narrow && mobileView === "preview") setFocusVersion((value) => value + 1); }, [narrow, mobileView]);
  // Changing the website's default appearance in Site details also switches the preview to it.
  useEffect(() => { setMode(content.presentation.mode === "dark" ? "dark" : "light"); }, [content.presentation.mode]);
  const previewContent = useMemo(() => (mode === content.presentation.mode ? content : { ...content, presentation: { ...content.presentation, mode } }), [content, mode]);
  const pick = (request: PickerRequest) => setPicker(request);
  const tour = useEditorTour(host.context === "customer" && !readOnly);
  const tourSteps = useMemo(() => studioTourSteps({ showEditor: () => { if (narrow) setMobileView("edit"); }, showSection: (next) => go(next as StudioView), firstView: skin.sections[0]!.view }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [narrow, skin]);

  const views: Record<StudioView, () => ReactNode> = {
    welcome: () => <WelcomeEditor content={content} edit={edit} pick={pick} host={host} skin={skin} />,
    menu: () => <MenuEditor content={content} edit={edit} pick={pick} host={host} skin={skin} openItem={openItem} setOpenItem={setOpenItem} />,
    highlights: () => <HighlightsEditor content={content} edit={edit} pick={pick} host={host} skin={skin} openInMenu={(key) => { setView("menu"); setOpenItem(key); setFocusVersion((value) => value + 1); }} />,
    story: () => <StoryEditor content={content} edit={edit} pick={pick} host={host} skin={skin} />,
    gallery: () => <GalleryEditor content={content} edit={edit} pick={pick} host={host} skin={skin} />,
    visit: () => <VisitEditor content={content} edit={edit} skin={skin} />,
    details: () => <DetailsEditor content={content} edit={edit} pick={pick} host={host} skin={skin} />,
  };

  const saveState = host.saving ? "Saving…" : host.dirty ? "Unsaved changes" : "All changes saved";
  return createPortal(<div className={`ts-studio ts--${skin.id}`} data-mobile-view={mobileView} data-narrow={narrow || undefined} role="region" aria-label={`${skin.name} editor`}>
    <header className="ts-top">
      <Link className="ts-back" to={host.backHref} title={`Exit the editor and return to ${host.backLabel}`}><LogOut size={16} aria-hidden="true" style={{ transform: "scaleX(-1)" }} /><span className="ts-back-txt"><b>Exit editor</b><small>to {host.backLabel}</small></span></Link>
      <div className="ts-brand"><b>{skin.name}</b><span>{skin.subtitle} · {host.heading}</span></div>
      <div className="ts-actions">
        <span className={`ts-savestate${host.dirty ? " is-dirty" : ""}`} role="status">{saveState}</span>
        <button type="button" className={`ts-btn ts-btn--tour${tour.seen ? "" : " is-new"}`} onClick={tour.start} title={guidance.tour.help}><CircleHelp size={15} aria-hidden="true" />{tour.seen ? guidance.tour.restart : guidance.tour.start}</button>
        <button type="button" className="ts-btn ts-btn--primary ts-save" disabled={readOnly || host.saving || !host.dirty} onClick={host.onSave}>{host.saving ? <LoaderCircle size={15} className="ts-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}{host.saveLabel}</button>
        {host.publish && <button type="button" className="ts-btn ts-btn--publish" disabled={!host.publish.available || host.publish.publishing} onClick={host.publish.onPublish} title={host.dirty ? "Save your changes before publishing" : undefined}>{host.publish.publishing ? <LoaderCircle size={15} className="ts-spin" aria-hidden="true" /> : <ExternalLink size={15} aria-hidden="true" />}Publish</button>}
      </div>
    </header>
    <nav className="ts-tabs" aria-label="Website sections"><div className="ts-tabs-in">{sections.map((entry, index) => <button type="button" key={entry.view} aria-pressed={entry.view === view} onClick={() => go(entry.view)}><small>{String(index + 1).padStart(2, "0")}</small>{entry.label}</button>)}</div></nav>
    <div className="ts-viewswitch" role="group" aria-label="Show">
      <button type="button" aria-pressed={mobileView === "edit"} onClick={() => setMobileView("edit")}><PencilLine size={16} aria-hidden="true" />Editor</button>
      <button type="button" aria-pressed={mobileView === "preview"} onClick={() => setMobileView("preview")}><Smartphone size={16} aria-hidden="true" />Preview</button>
    </div>
    {(host.error || host.notice || host.validationIssues?.length || host.publish?.stateLabel || readOnly) && <div className="ts-messages">
      {readOnly && <p className="ts-msg ts-msg--warn">You can view this website, but your access does not allow editing it.</p>}
      {host.error && <p className="ts-msg ts-msg--error" role="alert">{host.error}</p>}
      {host.validationIssues?.length ? <div className="ts-msg ts-msg--error" role="alert"><b>Fix before saving:</b><ul>{host.validationIssues.slice(0, 6).map((issue) => <li key={issue}>{issue}</li>)}</ul></div> : null}
      {host.notice && <p className="ts-msg ts-msg--ok" role="status">{host.notice}</p>}
      {host.publish?.stateLabel && <p className="ts-msg ts-msg--info">{host.publish.stateLabel}{host.publish.liveUrl && <> · <a href={host.publish.liveUrl} target="_blank" rel="noreferrer">View live site<ExternalLink size={13} aria-hidden="true" /></a></>}</p>}
    </div>}
    <div className="ts-work">
      <main className="ts-panel" ref={panelRef} aria-label="Editing controls">
        <header className="ts-panel-head"><p className="ts-kicker">{sections.indexOf(section) + 1} of {sections.length} · {section.label}</p><h1>{section.title}</h1><p>{section.intro}</p></header>
        <fieldset className="ts-panel-body" disabled={readOnly}>{views[view]()}</fieldset>
      </main>
      <section className="ts-show" aria-label="Live preview">
        <div className="ts-preview-tools">
          <div className="ts-seg" role="group" aria-label="Preview size">{(Object.keys(studioDevices) as StudioDevice[]).map((key) => <button type="button" key={key} aria-pressed={device === key} onClick={() => setDevice(key)}>{key === "desktop" ? <Monitor size={15} aria-hidden="true" /> : key === "tablet" ? <Tablet size={15} aria-hidden="true" /> : <Smartphone size={15} aria-hidden="true" />}<span>{studioDevices[key].label}</span></button>)}</div>
          <div className="ts-seg" role="group" aria-label="Preview light or dark mode"><button type="button" aria-pressed={mode === "light"} onClick={() => setMode("light")}><Sun size={15} aria-hidden="true" /><span>Daylight</span></button><button type="button" aria-pressed={mode === "dark"} onClick={() => setMode("dark")}><Moon size={15} aria-hidden="true" /><span>Evening</span></button></div>
          <span className="ts-scale">{studioDevices[device].width} px · {Math.round(scale * 100)}%</span>
        </div>
        <div className="ts-glass" data-device={device}>
          <StudioPreview content={previewContent} device={device} mediaBasePath={host.media.previewBasePath} focusAnchors={studioSectionAnchors(section, content)} focusVersion={focusVersion} onScale={setScale} label={`Live ${studioDevices[device].label.toLowerCase()} preview of ${content.businessName}`} />
        </div>
      </section>
    </div>
    {picker && <StudioImagePicker maxUploadBytes={host.media.maxUploadBytes} title={picker.title} intro={picker.intro} current={picker.current} currentAlt={picker.alt} round={picker.round} removable={picker.removable}
      uploads={host.media.uploads} resolve={host.media.resolve} onUpload={host.media.upload}
      onChoose={(choice) => { picker.apply(choice); setPicker(undefined); }} onRemove={() => { picker.apply(null); setPicker(undefined); }} onClose={() => setPicker(undefined)} />}
    {tour.open && <GuidedTour steps={tourSteps} narrow={narrow} prefix="ts" scope=".ts-studio" className={`ts--${skin.id}`} onClose={tour.close} />}
    {host.overlays}
  </div>, document.body);
}

type EditorProps = { content: StudioContent; edit: Update; pick: (request: PickerRequest) => void; host: StudioHost; skin: StudioSkin };

/* ---------- photo slot ---------- */
function Photo({ label, note, url, alt, host, onPick, round, compact }: { label: string; note?: string; url?: string; alt?: string; host: StudioHost; onPick: () => void; round?: boolean; compact?: boolean }) {
  return <div className={`ts-photo${round ? " ts-photo--round" : ""}${compact ? " ts-photo--compact" : ""}`}>
    <button type="button" className="ts-photo-img" onClick={onPick} aria-label={`${url ? "Change" : "Add"} photo: ${label}`}>{url ? <img src={host.media.resolve(url)} alt="" /> : <span className="ts-empty-photo"><ImagePlus size={22} aria-hidden="true" /></span>}</button>
    <div className="ts-photo-txt"><b>{label}</b>{note && <small>{note}</small>}<small className="ts-photo-alt">{url ? alt || "No description yet" : "No photo yet"}</small>
      <span className="ts-btnrow"><button type="button" className="ts-btn ts-btn--sm" onClick={onPick}><ImagePlus size={14} aria-hidden="true" />{url ? "Replace photo" : "Add a photo"}</button></span></div>
  </div>;
}

/* ---------- welcome / hero ---------- */
function WelcomeEditor({ content, edit, pick, host, skin }: EditorProps) {
  const hero = content.hero;
  const photo = (key: "imageUrl" | "secondaryImageUrl", altKey: "imageAlt" | "secondaryImageAlt", title: string, note: string, round?: boolean) => <Photo label={title} note={note} url={hero[key]} alt={hero[altKey]} host={host} round={round}
    onPick={() => pick({ title, current: hero[key], alt: hero[altKey], removable: true, round, apply: (choice) => edit((draft) => { if (choice) { draft.hero[key] = choice.url; draft.hero[altKey] = choice.alt; } else { delete draft.hero[key]; delete draft.hero[altKey]; } }) })} />;
  return <>
    <Group title="Name & introduction" hint="Shown in the header, the footer and search results.">
      <Text label="Business name" value={content.businessName} max={200} serif required onChange={(value) => edit((draft) => { draft.businessName = value; })} />
      <Text label="Short description" value={content.description} area rows={2} max={5000} required onChange={(value) => edit((draft) => { draft.description = value; })} />
    </Group>
    <Group title="Headline" hint={skin.id === "butter" ? "The last phrase is set in italic terracotta on the site." : undefined}>
      <Text label="Main headline" value={hero.title} area rows={2} max={200} serif required onChange={(value) => edit((draft) => { draft.hero.title = value; })} />
      <Text label="Welcome text" value={hero.description} area rows={3} max={1000} required onChange={(value) => edit((draft) => { draft.hero.description = value; })} />
      <Text label="Supporting note" value={hero.supportingNote} max={240} placeholder="A short line, like a stamp" onChange={(value) => edit((draft) => { draft.hero.supportingNote = optionalText(value); })} />
    </Group>
    <Group title="Buttons" hint="Leave a label empty to use the template's default wording.">
      <div className="ts-two">
        <Text label="Main button" value={hero.primaryActionLabel} max={80} onChange={(value) => edit((draft) => { draft.hero.primaryActionLabel = optionalText(value); })} />
        <Text label="Second button" value={hero.secondaryActionLabel} max={80} onChange={(value) => edit((draft) => { draft.hero.secondaryActionLabel = optionalText(value); })} />
      </div>
    </Group>
    <Group title="Photos">
      {photo("imageUrl", "imageAlt", "Main photo", skin.id === "urban" ? "The tilted poster card beside the headline." : skin.id === "heritage" ? "Inside the large arch." : "Behind the window's glazing bars.")}
      {photo("secondaryImageUrl", "secondaryImageAlt", "Second photo", skin.id === "butter" ? "The round plate on the window sill." : "A smaller supporting photo.", skin.id === "butter")}
    </Group>
  </>;
}

/* ---------- menu / counter ---------- */
function MenuEditor({ content, edit, pick, host, skin, openItem, setOpenItem }: EditorProps & { openItem?: string; setOpenItem: (key?: string) => void }) {
  const categories = content.menu?.categories ?? [];
  const words = skin.words;
  const itemKey = (categoryId: string, itemId: string) => `${categoryId}:${itemId}`;
  return <>
    <VisibilitySwitch label={skin.sections.find((entry) => entry.view === "menu")!.label} on={sectionVisible(content, "menu")} onChange={(on) => edit((draft) => setSectionVisible(draft, "menu", on))} />
    <Group title="Heading">
      <Text label="Heading" value={content.menu?.title} max={120} serif onChange={(value) => edit((draft) => { menuOf(draft).title = value || "Our menu"; })} />
      <Text label="A line under it" value={content.menu?.intro} area rows={2} max={500} onChange={(value) => edit((draft) => { menuOf(draft).intro = optionalText(value); })} />
    </Group>
    <Group title={`${words.categories} & ${words.items.toLowerCase()}`} hint={`Drag a ${words.item.toLowerCase()} by its handle, or use the arrows, to change its place.`} className="ts-group--menu">
      {categories.length === 0 && <p className="ts-empty">No {words.categories.toLowerCase()} yet. Add one to start the menu.</p>}
      {categories.map((category, ci) => <CategoryBlock key={category.id} content={content} edit={edit} pick={pick} host={host} skin={skin} ci={ci} openItem={openItem} setOpenItem={setOpenItem} itemKey={itemKey} />)}
      <button type="button" className="ts-add ts-add--category" disabled={categories.length >= 30} onClick={() => edit((draft) => { addCategory(draft, `New ${words.category.toLowerCase()}`); })}><Plus size={16} aria-hidden="true" />{words.addCategory}</button>
    </Group>
  </>;
}

function CategoryBlock({ content, edit, pick, host, skin, ci, openItem, setOpenItem, itemKey }: EditorProps & { ci: number; openItem?: string; setOpenItem: (key?: string) => void; itemKey: (c: string, i: string) => string }) {
  const categories = content.menu!.categories;
  const category = categories[ci]!;
  const words = skin.words;
  const drag = useDragReorder((from, to) => edit((draft) => { moveInArray(menuOf(draft).categories[ci]!.items, from, to); }));
  const currency = category.items[0]?.price.currency ?? "ETB";
  return <section className="ts-category" aria-label={`${category.name} ${words.category.toLowerCase()}`}>
    <header className="ts-category-head">
      <label className="ts-plaque"><span className="ts-sr">{words.category} name</span><input value={category.name} maxLength={100} onChange={(event) => { const value = event.target.value; edit((draft) => { menuOf(draft).categories[ci]!.name = value; }); }} /></label>
      <select className="ts-mini" value={category.type ?? "food"} aria-label={`Kind of ${words.category.toLowerCase()}`} onChange={(event) => { const value = event.target.value as "food" | "drinks"; edit((draft) => { menuOf(draft).categories[ci]!.type = value; }); }}><option value="food">Food</option><option value="drinks">Drinks</option></select>
      <span className="ts-tools">
        <IconButton label={`Move ${category.name} up`} disabled={ci === 0} onClick={() => edit((draft) => { moveInArray(menuOf(draft).categories, ci, ci - 1); })}><ArrowUp size={15} /></IconButton>
        <IconButton label={`Move ${category.name} down`} disabled={ci === categories.length - 1} onClick={() => edit((draft) => { moveInArray(menuOf(draft).categories, ci, ci + 1); })}><ArrowDown size={15} /></IconButton>
        <IconButton danger label={`Delete the ${category.name} ${words.category.toLowerCase()}`} onClick={() => { if (window.confirm(`Delete “${category.name}” and its ${category.items.length} ${words.items.toLowerCase()}? This cannot be undone after saving.`)) edit((draft) => { menuOf(draft).categories.splice(ci, 1); }); }}><Trash2 size={15} /></IconButton>
      </span>
    </header>
    <input className="ts-category-desc" value={category.description ?? ""} maxLength={300} placeholder={`A line about this ${words.category.toLowerCase()}`} aria-label={`Description of ${category.name}`} onChange={(event) => { const value = event.target.value; edit((draft) => { menuOf(draft).categories[ci]!.description = optionalText(value); }); }} />
    <ol className="ts-rows">{category.items.map((item, ii) => {
      const key = itemKey(category.id, item.id);
      const open = openItem === key;
      return <li key={item.id} className={`ts-row-wrap${open ? " is-open" : ""}`}>
        <div className={`ts-row${drag.over === ii ? " is-over" : ""}${item.featured ? " is-featured" : ""}`} {...drag.props(ii)}>
          <span className="ts-grip" title="Drag to reorder" aria-hidden="true"><GripVertical size={16} /></span>
          <button type="button" className="ts-row-main" aria-expanded={open} onClick={() => setOpenItem(open ? undefined : key)}>
            <span className="ts-row-thumb">{item.imageUrl ? <img src={host.media.resolve(item.imageUrl)} alt="" /> : <span>{item.name.charAt(0) || "?"}</span>}</span>
            <span className="ts-row-txt"><b>{item.name || `Unnamed ${words.item.toLowerCase()}`}</b><small>{item.description || "No description yet"}</small></span>
            {item.featured && <Star size={15} className="ts-row-star" aria-label="Featured" />}
            <span className="ts-price">{item.price.currency} {item.price.amount}</span>
          </button>
          <span className="ts-tools ts-row-tools">
            <IconButton label={`Move ${item.name} up`} disabled={ii === 0} onClick={() => edit((draft) => { moveInArray(menuOf(draft).categories[ci]!.items, ii, ii - 1); })}><ArrowUp size={14} /></IconButton>
            <IconButton label={`Move ${item.name} down`} disabled={ii === category.items.length - 1} onClick={() => edit((draft) => { moveInArray(menuOf(draft).categories[ci]!.items, ii, ii + 1); })}><ArrowDown size={14} /></IconButton>
          </span>
        </div>
        {open && <ItemTag content={content} edit={edit} pick={pick} host={host} skin={skin} ci={ci} ii={ii} close={() => setOpenItem(undefined)} reopen={(nextCi, nextIi) => { const next = content.menu!.categories[nextCi]; if (next) setOpenItem(itemKey(next.id, item.id)); }} />}
      </li>;
    })}</ol>
    <button type="button" className="ts-add" disabled={category.items.length >= 100} onClick={() => { const created = studioId("item"); edit((draft) => { const added = addItem(draft, ci, `New ${words.item.toLowerCase()}`, created); if (added) added.price.currency = currency; }); setOpenItem(itemKey(category.id, created)); }}><Plus size={16} aria-hidden="true" />{words.addItem} to {category.name}</button>
  </section>;
}

function ItemTag({ content, edit, pick, host, skin, ci, ii, close, reopen }: EditorProps & { ci: number; ii: number; close: () => void; reopen: (ci: number, ii: number) => void }) {
  const categories = content.menu!.categories;
  const item = categories[ci]!.items[ii]!;
  const words = skin.words;
  const set = (mutate: (target: typeof item) => void) => edit((draft) => { mutate(menuOf(draft).categories[ci]!.items[ii]!); });
  return <div className="ts-tag" aria-label={`Edit ${item.name}`}>
    <div className="ts-tag-grid">
      <div className="ts-tag-photo">
        <button type="button" className="ts-tag-plate" onClick={() => pick({ title: `A photo for ${item.name}`, current: item.imageUrl, alt: item.imageAlt, removable: true, round: skin.id === "butter", apply: (choice) => set((target) => { if (choice) { target.imageUrl = choice.url; target.imageAlt = choice.alt; } else { delete target.imageUrl; delete target.imageAlt; } }) })} aria-label={`${item.imageUrl ? "Replace" : "Add"} the photo of ${item.name}`}>
          {item.imageUrl ? <img src={host.media.resolve(item.imageUrl)} alt="" /> : <span className="ts-empty-photo"><ImagePlus size={22} aria-hidden="true" /></span>}
        </button>
        {item.imageUrl && <button type="button" className="ts-btn ts-btn--sm ts-btn--quiet" onClick={() => set((target) => { delete target.imageUrl; delete target.imageAlt; })}>Remove photo</button>}
      </div>
      <div className="ts-tag-fields">
        <Text label="Name" value={item.name} max={120} serif required onChange={(value) => set((target) => { target.name = value; })} />
        <Text label="Description" value={item.description} area rows={2} max={500} onChange={(value) => set((target) => { target.description = optionalText(value); })} />
        <div className="ts-two">
          <label className="ts-field"><span>Price · {item.price.currency}</span><input type="number" min={0} max={1000000} step="0.01" inputMode="decimal" value={Number.isFinite(item.price.amount) ? item.price.amount : 0} onChange={(event) => { const amount = Math.max(0, Number(event.target.value) || 0); set((target) => { target.price = { ...target.price, amount }; }); }} /></label>
          <label className="ts-field"><span>{words.category}</span><select value={ci} onChange={(event) => { const to = Number(event.target.value); if (to === ci || !categories[to]) return; const index = categories[to]!.items.length; edit((draft) => { moveItemToCategory(draft, [ci, ii], to); }); reopen(to, index); }}>{categories.map((entry, index) => <option key={entry.id} value={index}>{entry.name}</option>)}</select></label>
        </div>
        <label className="ts-check"><input type="checkbox" checked={item.featured} onChange={(event) => { const featured = event.target.checked; set((target) => { target.featured = featured; }); }} /><span><Star size={14} aria-hidden="true" />Feature on the homepage</span></label>
      </div>
    </div>
    <footer className="ts-tag-foot">
      <button type="button" className="ts-btn ts-btn--danger" onClick={() => { if (window.confirm(`Delete “${item.name}”?`)) { edit((draft) => { menuOf(draft).categories[ci]!.items.splice(ii, 1); }); close(); } }}><Trash2 size={14} aria-hidden="true" />Delete {words.item.toLowerCase()}</button>
      <span className="ts-gap" />
      <button type="button" className="ts-btn ts-btn--dark" onClick={close}><Check size={14} aria-hidden="true" />Done</button>
    </footer>
  </div>;
}

/* ---------- highlights ---------- */
function HighlightsEditor({ content, edit, pick, host, skin, openInMenu }: EditorProps & { openInMenu: (key: string) => void }) {
  const featured = featuredEntries(content);
  const numerals = ["I", "II", "III"];
  const label = skin.sections.find((entry) => entry.view === "highlights")!;
  return <>
    <VisibilitySwitch label={label.label} on={content.featuredMenu.enabled} onChange={(on) => edit((draft) => { draft.featuredMenu.enabled = on; })} />
    <Group title="Heading">
      <Text label="Heading" value={content.featuredMenu.title} max={120} serif onChange={(value) => edit((draft) => { draft.featuredMenu.title = value || label.title; })} />
      <Text label="A line under it" value={content.featuredMenu.intro} area rows={2} max={500} onChange={(value) => edit((draft) => { draft.featuredMenu.intro = optionalText(value); })} />
    </Group>
    <Group title="On show" hint="The homepage shows the first three, in this order. The order follows the menu, so moving one here also moves it on the menu." className="ts-highlights">
      <ol className="ts-slots">{[0, 1, 2].map((n) => {
        const entry = featured[n];
        if (!entry) return <li key={n} className="ts-slot is-empty"><span className="ts-slot-no">{numerals[n]}</span><span className="ts-slot-thumb"><span>?</span></span><span className="ts-slot-txt"><b>An empty place</b><small>Choose from the menu below.</small></span></li>;
        const { item, category, categoryIndex, itemIndex } = entry;
        return <li key={`${category.id}:${item.id}`} className="ts-slot">
          <span className="ts-slot-no">{numerals[n]}</span>
          <button type="button" className="ts-slot-thumb" aria-label={`Change the photo of ${item.name}`} onClick={() => pick({ title: `A photo for ${item.name}`, current: item.imageUrl, alt: item.imageAlt, removable: true, round: skin.id === "butter", apply: (choice) => edit((draft) => { const target = menuOf(draft).categories[categoryIndex]!.items[itemIndex]!; if (choice) { target.imageUrl = choice.url; target.imageAlt = choice.alt; } else { delete target.imageUrl; delete target.imageAlt; } }) })}>{item.imageUrl ? <img src={host.media.resolve(item.imageUrl)} alt="" /> : <span>{item.name.charAt(0)}</span>}</button>
          <span className="ts-slot-txt"><b>{item.name}</b><small>{category.name} · {item.price.currency} {item.price.amount}</small><button type="button" className="ts-textlink" onClick={() => openInMenu(`${category.id}:${item.id}`)}>Edit name, text & price</button></span>
          <span className="ts-tools">
            <IconButton label="Show earlier" disabled={n === 0} onClick={() => edit((draft) => { moveFeatured(draft, n, -1); })}><ArrowUp size={14} /></IconButton>
            <IconButton label="Show later" disabled={n >= Math.min(featured.length, 3) - 1} onClick={() => edit((draft) => { moveFeatured(draft, n, 1); })}><ArrowDown size={14} /></IconButton>
            <IconButton label={`Stop featuring ${item.name}`} onClick={() => edit((draft) => { menuOf(draft).categories[categoryIndex]!.items[itemIndex]!.featured = false; })}><X size={14} /></IconButton>
          </span>
        </li>;
      })}</ol>
      {featured.length > 3 && <p className="ts-warn">{featured.length} {skin.words.items.toLowerCase()} are featured; only the first three show. Remove {featured.length - 3}, or move the ones you want to the top.</p>}
    </Group>
    <Group title={`Choose from the menu`} hint="Click to feature an item; click again to stop featuring it.">
      {allEntries(content).length === 0 ? <p className="ts-empty">The menu is empty. Add {skin.words.items.toLowerCase()} first.</p> :
        <div className="ts-chips">{allEntries(content).map(({ item, category, categoryIndex, itemIndex }) => <button type="button" key={`${category.id}:${item.id}`} className="ts-chip" aria-pressed={item.featured} onClick={() => edit((draft) => { const target = menuOf(draft).categories[categoryIndex]!.items[itemIndex]!; target.featured = !target.featured; })}>
          <span className="ts-chip-thumb">{item.imageUrl ? <img src={host.media.resolve(item.imageUrl)} alt="" /> : item.name.charAt(0)}</span><span className="ts-chip-txt">{item.name}<small>{category.name}</small></span>{item.featured && <Star size={14} aria-hidden="true" />}
        </button>)}</div>}
    </Group>
  </>;
}

/* ---------- story ---------- */
function StoryEditor({ content, edit, pick, host }: EditorProps) {
  const about = content.about ?? { title: "Our story", story: "" };
  const details = about.details ?? [];
  const setAbout = (mutate: (target: NonNullable<StudioContent["about"]>) => void) => edit((draft) => { draft.about ??= { title: "Our story", story: "" }; mutate(draft.about); });
  return <>
    <VisibilitySwitch label="Story" on={sectionVisible(content, "about")} onChange={(on) => edit((draft) => setSectionVisible(draft, "about", on))} />
    <Group title="The story">
      <Text label="Heading" value={about.title} max={120} serif onChange={(value) => setAbout((target) => { target.title = value || "Our story"; })} />
      <Text label="Story" value={about.story} area rows={7} max={5000} onChange={(value) => setAbout((target) => { target.story = value; })} />
      <Text label="A line to remember" value={about.supportingDescription} area rows={2} max={1000} onChange={(value) => setAbout((target) => { target.supportingDescription = optionalText(value); })} />
    </Group>
    <Group title="Story photo">
      <Photo label="Photo beside the story" url={about.imageUrl} alt={about.imageAlt} host={host} onPick={() => pick({ title: "Story photo", current: about.imageUrl, alt: about.imageAlt, removable: true, apply: (choice) => setAbout((target) => { if (choice) { target.imageUrl = choice.url; target.imageAlt = choice.alt; } else { delete target.imageUrl; delete target.imageAlt; } }) })} />
    </Group>
    <Group title="Little facts" hint="Short notes listed with the story, up to eight.">
      <ol className="ts-list">{details.map((detail, index) => <li key={index}>
        <span className="ts-list-no">{index + 1}</span>
        <input value={detail} maxLength={200} aria-label={`Fact ${index + 1}`} onChange={(event) => { const value = event.target.value; setAbout((target) => { target.details![index] = value; }); }} />
        <span className="ts-tools">
          <IconButton label="Move up" disabled={index === 0} onClick={() => setAbout((target) => { moveInArray(target.details!, index, index - 1); })}><ArrowUp size={14} /></IconButton>
          <IconButton label="Move down" disabled={index === details.length - 1} onClick={() => setAbout((target) => { moveInArray(target.details!, index, index + 1); })}><ArrowDown size={14} /></IconButton>
          <IconButton danger label={`Remove fact ${index + 1}`} onClick={() => setAbout((target) => { target.details!.splice(index, 1); })}><X size={14} /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" disabled={details.length >= 8} onClick={() => setAbout((target) => { (target.details ??= []).push("A new fact"); })}><Plus size={16} aria-hidden="true" />Add a fact</button>
    </Group>
  </>;
}

/* ---------- gallery ---------- */
function GalleryEditor({ content, edit, pick, host, skin }: EditorProps) {
  const gallery = content.gallery ?? { title: skin.words.photoWall, images: [] };
  const setGallery = (mutate: (target: NonNullable<StudioContent["gallery"]>) => void) => edit((draft) => { draft.gallery ??= { title: skin.words.photoWall, images: [] }; mutate(draft.gallery); });
  const drag = useDragReorder((from, to) => setGallery((target) => { moveInArray(target.images, from, to); }));
  const images = gallery.images;
  return <>
    <VisibilitySwitch label={skin.words.photoWall} on={sectionVisible(content, "gallery")} onChange={(on) => edit((draft) => setSectionVisible(draft, "gallery", on))} disabled={!images.length && !sectionVisible(content, "gallery")} />
    <Group title="Heading">
      <Text label="Heading" value={gallery.title} max={120} serif onChange={(value) => setGallery((target) => { target.title = value || skin.words.photoWall; })} />
      <Text label="A line under it" value={gallery.intro} area rows={2} max={500} onChange={(value) => setGallery((target) => { target.intro = optionalText(value); })} />
    </Group>
    <Group title="Photos" hint="Drag a photo, or use the arrows, to change the order. Up to 24.">
      <div className="ts-gallery">{images.map((image, index) => <figure key={image.id} className={`ts-gframe${drag.over === index ? " is-over" : ""}`} {...drag.props(index)}>
        <button type="button" className="ts-gimg" onClick={() => pick({ title: `Photo ${index + 1}`, current: image.imageUrl, alt: image.alt, apply: (choice) => setGallery((target) => { if (choice) Object.assign(target.images[index]!, { imageUrl: choice.url, alt: choice.alt }); }) })} aria-label={`Replace photo ${index + 1}`}><img src={host.media.resolve(image.imageUrl)} alt="" /><span className="ts-gimg-hint"><ImagePlus size={13} aria-hidden="true" />Replace</span></button>
        <input value={image.caption ?? ""} maxLength={200} placeholder="Caption" aria-label={`Caption for photo ${index + 1}`} onChange={(event) => { const value = event.target.value; setGallery((target) => { target.images[index]!.caption = optionalText(value); }); }} />
        <div className="ts-gtools"><span className="ts-gno">{index + 1}</span>
          <IconButton label="Move earlier" disabled={index === 0} onClick={() => setGallery((target) => { moveInArray(target.images, index, index - 1); })}><ArrowLeft size={14} /></IconButton>
          <IconButton label="Move later" disabled={index === images.length - 1} onClick={() => setGallery((target) => { moveInArray(target.images, index, index + 1); })}><ArrowRight size={14} /></IconButton>
          <span className="ts-gap" />
          <IconButton danger label={`Remove photo ${index + 1}`} onClick={() => { if (window.confirm(`Remove photo ${index + 1}?`)) edit((draft) => { draft.gallery!.images.splice(index, 1); if (!draft.gallery!.images.length) setSectionVisible(draft, "gallery", false); }); }}><Trash2 size={14} /></IconButton>
        </div>
      </figure>)}
        {images.length < 24 && <button type="button" className="ts-gframe ts-gframe--add" onClick={() => pick({ title: "Add a photo", apply: (choice) => { if (choice) setGallery((target) => { target.images.push({ id: studioId("photo"), imageUrl: choice.url, alt: choice.alt }); }); } })}><Plus size={22} aria-hidden="true" /><span>Add a photo</span></button>}
      </div>
    </Group>
  </>;
}

/* ---------- hours & address ---------- */
function VisitEditor({ content, edit }: Omit<EditorProps, "pick" | "host">) {
  const contact = content.contact ?? {};
  const address = contact.address ?? {};
  const setContact = (mutate: (target: NonNullable<StudioContent["contact"]>) => void) => edit((draft) => { draft.contact ??= {}; mutate(draft.contact); });
  const setAddress = (key: "street" | "locality" | "region" | "country", value: string) => setContact((target) => { target.address = { ...target.address, [key]: optionalText(value) }; });
  const setHandle = (key: "instagram" | "facebook" | "whatsapp", value: string) => setContact((target) => { target.socialHandles = { ...target.socialHandles, [key]: optionalText(value) }; });
  return <>
    <VisibilitySwitch label="Visit" on={sectionVisible(content, "contact")} onChange={(on) => edit((draft) => setSectionVisible(draft, "contact", on))} />
    <Group title="Opening hours" hint="Click a day's sign to open or close it.">
      <div className="ts-hours">{days.map((day) => {
        const hours = contact.openingHours?.find((entry) => entry.day === day);
        const closed = !hours || hours.closed;
        return <div key={day} className={`ts-day${closed ? " is-closed" : ""}`}>
          <span className="ts-day-name">{cap(day)}</span>
          <button type="button" className="ts-door" role="switch" aria-checked={!closed} aria-label={`${cap(day)}: ${closed ? "closed" : "open"}`} onClick={() => edit((draft) => setOpeningHours(draft, day, { closed: !closed }))}>{closed ? "Closed" : "Open"}</button>
          <span className="ts-day-times">{closed ? <span className="ts-day-rest">Closed all day</span> : <>
            <input type="time" value={hours?.opensAt ?? ""} aria-label={`${cap(day)} opens`} onChange={(event) => { const value = event.target.value; if (value) edit((draft) => setOpeningHours(draft, day, { opensAt: value })); }} />
            <span className="ts-to">to</span>
            <input type="time" value={hours?.closesAt ?? ""} aria-label={`${cap(day)} closes`} onChange={(event) => { const value = event.target.value; if (value) edit((draft) => setOpeningHours(draft, day, { closesAt: value })); }} />
          </>}</span>
        </div>;
      })}</div>
      <button type="button" className="ts-btn" onClick={() => edit((draft) => copyWeekdayHours(draft))}>Copy Monday’s hours to Tuesday–Friday</button>
    </Group>
    <Group title="Address">
      <Text label="Street" value={address.street} max={200} onChange={(value) => setAddress("street", value)} />
      <div className="ts-two"><Text label="City" value={address.locality} max={120} onChange={(value) => setAddress("locality", value)} /><Text label="Region" value={address.region} max={120} onChange={(value) => setAddress("region", value)} /></div>
      <Text label="Country" value={address.country} max={120} onChange={(value) => setAddress("country", value)} />
      <label className="ts-check"><input type="checkbox" checked={Boolean(contact.mapEnabled)} onChange={(event) => { const on = event.target.checked; setContact((target) => { target.mapEnabled = on; }); }} /><span>Show the map</span></label>
    </Group>
    <Group title="Contact" hint="Phone numbers may use digits, spaces, +, ( ) and -.">
      <div className="ts-two">
        <Text label="Phone" value={contact.phone} max={40} onChange={(value) => setContact((target) => { target.phone = optionalText(value); })} />
        <Text label="Email" value={contact.email} max={254} onChange={(value) => setContact((target) => { target.email = optionalText(value); })} />
      </div>
      <Text label="Instagram" value={contact.socialHandles?.instagram} max={100} placeholder="@yourcafe" onChange={(value) => setHandle("instagram", value)} />
      <Text label="Facebook" value={contact.socialHandles?.facebook} max={120} onChange={(value) => setHandle("facebook", value)} />
      <Text label="WhatsApp" value={contact.socialHandles?.whatsapp} max={40} onChange={(value) => setHandle("whatsapp", value)} />
    </Group>
  </>;
}

/* ---------- site details: settings that used to live only in the old editor ---------- */
function DetailsEditor({ content, edit, pick, host }: EditorProps) {
  const logo = content.logo ?? {};
  const seo = content.seo;
  return <>
    <Group title="Logo" hint="Shown in the header in place of the name, where the template uses a logo.">
      <Photo label="Logo" url={logo.imageUrl} alt={logo.imageAlt} host={host} onPick={() => pick({ title: "Logo", intro: "A square or wide PNG with a transparent background works best.", current: logo.imageUrl, alt: logo.imageAlt, removable: true, apply: (choice) => edit((draft) => { if (choice) draft.logo = { imageUrl: choice.url, imageAlt: choice.alt }; else delete draft.logo; }) })} />
    </Group>
    <Group title="Search & sharing" hint="How the website appears in search results and when its link is shared.">
      <Text label="Page title" value={seo.title} max={300} required onChange={(value) => edit((draft) => { draft.seo.title = value; })} />
      <Text label="Search description" value={seo.description} area rows={3} max={1000} required onChange={(value) => edit((draft) => { draft.seo.description = value; })} />
      <Photo label="Sharing image" note="Shown when the link is shared on social media and in messages." url={seo.openGraphImageUrl} alt={seo.openGraphImageUrl ? "Sharing image" : undefined} host={host}
        onPick={() => pick({ title: "Sharing image", intro: "A wide photo (about 1200 × 630) works best.", current: seo.openGraphImageUrl, alt: "Sharing image", removable: true, apply: (choice) => edit((draft) => { if (choice) draft.seo.openGraphImageUrl = choice.url; else delete draft.seo.openGraphImageUrl; }) })} />
    </Group>
    <Group title="Appearance & motion">
      <div className="ts-field"><span>Visitors first see</span>
        <div className="ts-seg ts-seg--field" role="radiogroup" aria-label="Default appearance">{(["light", "dark"] as const).map((value) => <button type="button" role="radio" key={value} aria-checked={content.presentation.mode === value} aria-pressed={content.presentation.mode === value} onClick={() => edit((draft) => { draft.presentation.mode = value; })}>{value === "light" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}<span>{value === "light" ? "Daylight" : "Evening"}</span></button>)}</div>
        <small>The preview switches to match. Visitors can still change it where the template offers a switch.</small>
      </div>
      <label className="ts-check"><input type="checkbox" checked={content.settings?.disableAnimations ?? false} onChange={(event) => { const disableAnimations = event.target.checked; edit((draft) => { draft.settings = { ...draft.settings, disableAnimations }; }); }} /><span>Turn off animations on the website</span></label>
    </Group>
    {(host.siteAddress || host.detailsExtras) && <Group title="Website">
      {host.siteAddress && <div className="ts-field"><span>Website address</span><a className="ts-address" href={host.siteAddress} target="_blank" rel="noreferrer">{host.siteAddress}<ExternalLink size={13} aria-hidden="true" /></a><small>The address is set when the website is created.</small></div>}
      {host.detailsExtras}
    </Group>}
  </>;
}
