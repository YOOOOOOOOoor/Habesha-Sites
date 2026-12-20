import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { CircleHelp, Eye, EyeOff, ExternalLink, ImagePlus, LoaderCircle, LogOut, Monitor, PencilLine, Save, Smartphone, Tablet } from "lucide-react";
import { GuidedTour } from "@/features/guidance/GuidedTour";
import { studioTourSteps, useEditorTour } from "@/features/guidance/editorTour";
import { guidance } from "@/content/guidance";
import type { PublicRendererComponent, PublicRendererContext } from "@/templates/rendererRegistry";
import { CatalogPreview, catalogDevices, type CatalogDevice } from "./CatalogPreview";
import { CatalogImagePicker, type CatalogImageChoice, type CatalogLibraryImage } from "./CatalogImagePicker";
import type { CatalogSkin } from "./catalogSkins";
import "@/styles/templateStudio.css";
import "./catalogStudio.css";

/** What differs between the admin (template defaults) and customer (own website) studios. */
export type CatalogHost = {
  context: "admin" | "customer";
  backHref: string;
  backLabel: string;
  heading: string;
  canEdit: boolean;
  saving: boolean;
  dirty: boolean;
  error?: string;
  notice?: string;
  onSave: () => void;
  saveLabel: string;
  publish?: { available: boolean; publishing: boolean; onPublish: () => void; stateLabel: string; liveUrl?: string };
  media: { uploads: CatalogLibraryImage[]; resolve: (url: string) => string; upload?: (file: File) => Promise<CatalogLibraryImage>; maxUploadBytes?: number };
  /** Public address shown read-only under Site details (customer websites only). */
  siteAddress?: string;
  overlays?: ReactNode;
};

export type PickerRequest = { title: string; intro?: string; current?: string; alt?: string; removable?: boolean; uploadsOnly?: boolean; apply: (choice: CatalogImageChoice | null) => void };
export type StudioApi<T> = {
  content: T;
  edit: (mutate: (draft: T) => void) => void;
  pick: (request: PickerRequest) => void;
  host: CatalogHost;
  skin: CatalogSkin;
  go: (view: string) => void;
  open?: string;
  setOpen: (key?: string) => void;
};

/** The studio covers the whole window: the dashboard behind it is made inert and stops scrolling. */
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

function useNarrow() {
  const query = "(max-width: 900px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => { const media = window.matchMedia(query); const listen = () => setNarrow(media.matches); media.addEventListener("change", listen); return () => media.removeEventListener("change", listen); }, []);
  return narrow;
}

/* ---------- shared controls ---------- */
export function Text({ label, value, onChange, area, rows = 3, max, hint, serif, placeholder, required, type = "text" }: { label: string; value?: string; onChange: (value: string) => void; area?: boolean; rows?: number; max?: number; hint?: string; serif?: boolean; placeholder?: string; required?: boolean; type?: "text" | "email" | "url" | "tel" }) {
  const current = value ?? "";
  const missing = required && !current.trim();
  return <label className={`ts-field${serif ? " ts-field--serif" : ""}${missing ? " is-missing" : ""}`}>
    <span>{label}{max ? <em>{current.length}/{max}</em> : null}</span>
    {area ? <textarea rows={rows} value={current} maxLength={max} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      : <input type={type} value={current} maxLength={max} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />}
    {missing ? <small className="ts-field-warn">Required before saving.</small> : hint ? <small>{hint}</small> : null}
  </label>;
}

export function Group({ title, hint, children, className = "" }: { title: string; hint?: string; children: ReactNode; className?: string }) {
  return <section className={`ts-group ${className}`}><header className="ts-group-h"><h2>{title}</h2>{hint && <p>{hint}</p>}</header>{children}</section>;
}

export function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return <button type="button" className={`ts-icon${danger ? " ts-icon--danger" : ""}`} onClick={onClick} disabled={disabled} aria-label={label} title={label}>{children}</button>;
}

export function Check({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; hint?: string }) {
  return <label className="ts-check cs-check"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;
}

/** Section visibility. Hiding a section never deletes its content. */
export function VisibilitySwitch({ label, on, onChange, where = "homepage" }: { label: string; on: boolean; onChange: (on: boolean) => void; where?: string }) {
  return <div className={`ts-vis${on ? "" : " is-off"}`}>
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="ts-vis-track" aria-hidden="true"><i /></span>
      <span className="ts-vis-txt"><small>{label}</small>{on ? <><Eye size={14} aria-hidden="true" />Shown on the {where}</> : <><EyeOff size={14} aria-hidden="true" />Hidden from the {where}</>}</span>
    </button>
    {!on && <p className="ts-vis-note" role="note">Hidden from visitors. Everything below is kept; switch it back on at any time.</p>}
  </div>;
}

export function Photo({ label, note, url, alt, host, onPick, compact }: { label: string; note?: string; url?: string; alt?: string; host: CatalogHost; onPick: () => void; compact?: boolean }) {
  return <div className={`ts-photo${compact ? " ts-photo--compact" : ""}`}>
    <button type="button" className="ts-photo-img" onClick={onPick} aria-label={`${url ? "Change" : "Add"} photo: ${label}`}>{url ? <img src={host.media.resolve(url)} alt="" /> : <span className="ts-empty-photo"><ImagePlus size={22} aria-hidden="true" /></span>}</button>
    <div className="ts-photo-txt"><b>{label}</b>{note && <small>{note}</small>}<small className="ts-photo-alt">{url ? alt || "No description yet" : "No photo yet"}</small>
      <span className="ts-btnrow"><button type="button" className="ts-btn ts-btn--sm" onClick={onPick}><ImagePlus size={14} aria-hidden="true" />{url ? "Replace photo" : "Add a photo"}</button></span></div>
  </div>;
}

/** HTML5 drag reorder for list rows; the arrow buttons remain the keyboard and touch path. */
export function useDragReorder(onMove: (from: number, to: number) => void) {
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

export function moveInArray<T>(items: T[], from: number, to: number): boolean {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return false;
  const [entry] = items.splice(from, 1);
  items.splice(to, 0, entry!);
  return true;
}
export const studioId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
export const optionalText = (value: string) => (value.trim() ? value : undefined);

/* ---------- the studio shell ---------- */
export function CatalogStudio<T>({ skin, content, update, host, renderView, renderer, buildContext, basePath, title }: {
  skin: CatalogSkin;
  content: T;
  update: (mutate: (draft: T) => void) => void;
  host: CatalogHost;
  renderView: (view: string, api: StudioApi<T>) => ReactNode;
  renderer: PublicRendererComponent;
  buildContext: (content: T, path: string, navigate: (path: string) => void) => PublicRendererContext;
  basePath: string;
  /** The site's own name, used in the preview label. */
  title: string;
}) {
  const narrow = useNarrow();
  useFullScreenEditor();
  const [view, setView] = useState(skin.sections[0]!.view);
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [device, setDevice] = useState<CatalogDevice>(() => (typeof window !== "undefined" && window.innerWidth < 900 ? "mobile" : "desktop"));
  const [focusVersion, setFocusVersion] = useState(0);
  const [scale, setScale] = useState(1);
  const [picker, setPicker] = useState<PickerRequest>();
  const [open, setOpen] = useState<string>();
  const panelRef = useRef<HTMLElement>(null);
  const section = skin.sections.find((entry) => entry.view === view) ?? skin.sections[0]!;
  const readOnly = !host.canEdit;
  const edit = useCallback((mutate: (draft: T) => void) => { if (!readOnly) update(mutate); }, [readOnly, update]);
  const go = (next: string) => { setView(next); setOpen(undefined); setFocusVersion((value) => value + 1); panelRef.current?.scrollTo({ top: 0 }); };
  useEffect(() => { if (narrow && mobileView === "preview") setFocusVersion((value) => value + 1); }, [narrow, mobileView]);
  const tour = useEditorTour(host.context === "customer" && !readOnly);
  const tourSteps = useMemo(() => studioTourSteps({ showEditor: () => { if (narrow) setMobileView("edit"); }, showSection: go, firstView: skin.sections[0]!.view }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [narrow, skin]);
  const api: StudioApi<T> = { content, edit, pick: setPicker, host, skin, go, open, setOpen };
  const saveState = host.saving ? "Saving…" : host.dirty ? "Unsaved changes" : "All changes saved";
  const contextFor = useCallback((path: string, navigate: (path: string) => void) => buildContext(content, path, navigate), [buildContext, content]);

  return createPortal(<div className={`ts-studio cs-studio ts--${skin.id}`} data-mobile-view={mobileView} data-narrow={narrow || undefined} role="region" aria-label={`${skin.name} editor`}>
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
    <nav className="ts-tabs" aria-label="Website sections"><div className="ts-tabs-in">{skin.sections.map((entry, index) => <button type="button" key={entry.view} aria-pressed={entry.view === view} onClick={() => go(entry.view)}><small>{String(index + 1).padStart(2, "0")}</small>{entry.label}</button>)}</div></nav>
    <div className="ts-viewswitch" role="group" aria-label="Show">
      <button type="button" aria-pressed={mobileView === "edit"} onClick={() => setMobileView("edit")}><PencilLine size={16} aria-hidden="true" />Editor</button>
      <button type="button" aria-pressed={mobileView === "preview"} onClick={() => setMobileView("preview")}><Smartphone size={16} aria-hidden="true" />Preview</button>
    </div>
    {(host.error || host.notice || host.publish?.stateLabel || readOnly) && <div className="ts-messages">
      {readOnly && <p className="ts-msg ts-msg--warn">You can view this website, but your access does not allow editing it.</p>}
      {host.error && <p className="ts-msg ts-msg--error" role="alert">{host.error}</p>}
      {host.notice && <p className="ts-msg ts-msg--ok" role="status">{host.notice}</p>}
      {host.publish?.stateLabel && <p className="ts-msg ts-msg--info">{host.publish.stateLabel}{host.publish.liveUrl && <> · <a href={host.publish.liveUrl} target="_blank" rel="noreferrer">View live site<ExternalLink size={13} aria-hidden="true" /></a></>}</p>}
    </div>}
    <div className="ts-work">
      <main className="ts-panel" ref={panelRef} aria-label="Editing controls">
        <header className="ts-panel-head"><p className="ts-kicker">{skin.sections.indexOf(section) + 1} of {skin.sections.length} · {section.label}</p><h1>{section.title}</h1><p>{section.intro}</p></header>
        <fieldset className="ts-panel-body" disabled={readOnly}>{renderView(view, api)}</fieldset>
      </main>
      <section className="ts-show" aria-label="Live preview">
        <div className="ts-preview-tools">
          <div className="ts-seg" role="group" aria-label="Preview size">{(Object.keys(catalogDevices) as CatalogDevice[]).map((key) => <button type="button" key={key} aria-pressed={device === key} onClick={() => setDevice(key)}>{key === "desktop" ? <Monitor size={15} aria-hidden="true" /> : key === "tablet" ? <Tablet size={15} aria-hidden="true" /> : <Smartphone size={15} aria-hidden="true" />}<span>{catalogDevices[key].label}</span></button>)}</div>
          <span className="cs-preview-page" title="The page shown in the preview">{section.path && section.path !== "/" ? `Page ${section.path}` : "Homepage"}</span>
          <span className="ts-scale">{catalogDevices[device].width} px · {Math.round(scale * 100)}%</span>
        </div>
        <div className="ts-glass" data-device={device}>
          <CatalogPreview renderer={renderer} buildContext={contextFor} basePath={basePath} device={device} focusPath={section.path ?? "/"} focusAnchor={section.anchor} focusVersion={focusVersion} onScale={setScale} label={`Live ${catalogDevices[device].label.toLowerCase()} preview of ${title}`} />
        </div>
      </section>
    </div>
    {picker && <CatalogImagePicker maxUploadBytes={host.media.maxUploadBytes} title={picker.title} intro={picker.intro} current={picker.current} currentAlt={picker.alt} removable={picker.removable} uploadsOnly={picker.uploadsOnly}
      uploads={host.media.uploads} library={skin.library} resolve={host.media.resolve} onUpload={host.media.upload} skinClass={`ts--${skin.id}`}
      onChoose={(choice) => { picker.apply(choice); setPicker(undefined); }} onRemove={() => { picker.apply(null); setPicker(undefined); }} onClose={() => setPicker(undefined)} />}
    {tour.open && <GuidedTour steps={tourSteps} narrow={narrow} prefix="ts" scope=".ts-studio" className={`ts--${skin.id}`} onClose={tour.close} />}
    {host.overlays}
  </div>, document.body);
}
