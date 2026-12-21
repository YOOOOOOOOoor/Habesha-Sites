import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ArrowLeft, ChevronRight, CircleAlert, CreditCard, Eye, EyeOff, Globe, HelpCircle, Home, ImageIcon, LayoutGrid, ListOrdered, Loader2, Mail,
  Monitor, MoreHorizontal, PanelBottom, RotateCcw, Save, Send, ShieldCheck, Smartphone, Sparkles, Tablet, Tag, X,
} from "lucide-react";
import { homepageMediaSources, resolveHomepageContent, sameJsonValue, type AdminHomepageDraftState, type AdminHomepageMedia, type CatalogTemplate, type HomepageImage } from "@habesha/contracts";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { fetchPublicHomepageFeaturedTemplates } from "@/features/marketing/homepageApi";
import { fetchPublicHomepageTemplates } from "@/features/marketing/home/featuredTemplates";
import { deleteHomepageMedia, discardHomepageDraft, fetchHomepageDraft, fetchHomepageMedia, publishHomepageDraft, saveHomepageDraft, uploadHomepageMedia } from "./homepageEditorApi";
import { EDITOR_SECTIONS, getAt, imageSlots, resetSection, samePage, sectionMeta, sectionOfIssue, setAt, toWorking, validate, type EditorSectionId, type Path, type WorkingContent } from "./editorModel";
import { EditorContext, Switch, type EditorApi } from "./editorFields";
import { CategoriesForm, ContactForm, CtaForm, FaqForm, FeaturesForm, FooterForm, HeroForm, PricingForm, StepsForm, TrustForm } from "./SectionForms";
import { FeaturedTemplatesPanel } from "./FeaturedTemplatesPanel";
import { ImagePickerDialog, ImagesPanel, Modal } from "./ImageLibrary";
import type { PreviewMessage } from "./HomepagePreviewFrame";

const ICONS: Record<EditorSectionId, ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>> = {
  hero: Home, categories: Tag, templates: LayoutGrid, steps: ListOrdered, features: Sparkles, pricing: CreditCard, trust: ShieldCheck, faq: HelpCircle, contact: Mail, cta: Send, footer: PanelBottom, images: ImageIcon,
};
const DEVICES = [
  { id: "desktop", label: "Desktop", icon: Monitor, width: 1440 },
  { id: "tablet", label: "Tablet", icon: Tablet, width: 834 },
  { id: "mobile", label: "Mobile", icon: Smartphone, width: 390 },
] as const;
type DeviceId = typeof DEVICES[number]["id"];
type Busy = "save" | "publish" | "discard" | undefined;
type Confirm = "publish" | "discard" | { reset: EditorSectionId } | { deleteImage: AdminHomepageMedia } | undefined;

const SECTION_NAMES: Record<string, string> = {
  hero: "Hero", categoryBand: "Category band", featuredTemplates: "Featured templates", examples: "Featured templates", steps: "How it works", features: "Features", pricing: "Pricing",
  trust: "Trust", faq: "FAQ", contact: "Contact", cta: "Call to action", footer: "Footer", sections: "Section visibility", demo: "Homepage demonstration",
};
/** Readable names of the parts of the page that differ. */
function changedParts(before: WorkingContent, after: WorkingContent): string[] {
  const a = resolveHomepageContent(before) as Record<string, unknown>, b = resolveHomepageContent(after) as Record<string, unknown>;
  const names = new Set<string>();
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === "version" || sameJsonValue(a[key], b[key])) continue;
    if (key === "hero") {
      const ha = a.hero as Record<string, unknown>, hb = b.hero as Record<string, unknown>;
      for (const field of new Set([...Object.keys(ha), ...Object.keys(hb)])) if (!sameJsonValue(ha[field], hb[field])) names.add(field.startsWith("cta") ? "Call to action" : "Hero");
    } else names.add(SECTION_NAMES[key] ?? key);
  }
  return [...names];
}
function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const seconds = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
const errorText = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback;

/** The admin Home page editor: a live preview of the real homepage beside a panel of sections. */
export function HomepageEditor() {
  const [params, setParams] = useSearchParams();
  const selected = EDITOR_SECTIONS.some((section) => section.id === params.get("section")) ? params.get("section") as EditorSectionId : undefined;
  const [server, setServer] = useState<AdminHomepageDraftState>();
  const [working, setWorking] = useState<WorkingContent>();
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<Busy>();
  const [banner, setBanner] = useState<{ tone: "error" | "conflict"; text: string }>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [picker, setPicker] = useState<{ path: Path; label: string }>();
  const [device, setDevice] = useState<DeviceId>("desktop");
  const [previewOnly, setPreviewOnly] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [media, setMedia] = useState<AdminHomepageMedia[]>([]);
  const [mediaError, setMediaError] = useState("");
  const [templates, setTemplates] = useState<{ list: CatalogTemplate[]; libraryFeatured?: CatalogTemplate[]; loading: boolean; error: string }>({ list: [], loading: true, error: "" });

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoadError("");
    try {
      const state = await fetchHomepageDraft(signal);
      setServer(state); setWorking(toWorking(state.draft)); setBanner(undefined);
    } catch (cause) { if (!signal?.aborted) setLoadError(errorText(cause, "The home page could not be loaded.")); }
  }, []);
  const loadMedia = useCallback(async (signal?: AbortSignal) => {
    try { setMedia(await fetchHomepageMedia(signal)); setMediaError(""); } catch (cause) { if (!signal?.aborted) setMediaError(errorText(cause, "Uploaded images could not be loaded.")); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    void loadMedia(controller.signal);
    void Promise.all([
      fetchPublicHomepageTemplates(controller.signal),
      fetchPublicHomepageFeaturedTemplates(controller.signal, { limit: Number.POSITIVE_INFINITY }).then((data) => data.templates).catch(() => undefined),
    ]).then(([list, libraryFeatured]) => setTemplates({ list, libraryFeatured, loading: false, error: "" }))
      .catch((cause) => { if (!controller.signal.aborted) setTemplates({ list: [], loading: false, error: errorText(cause, "Templates could not be loaded.") }); });
    return () => controller.abort();
  }, [load, loadMedia]);

  const dirty = Boolean(server && working && !samePage(working, server.draft));
  const { ok: valid, issues } = useMemo(() => working ? validate(working) : { ok: true, issues: new Map<string, string>() }, [working]);
  const issueCount = useMemo(() => {
    const counts = new Map<EditorSectionId, number>();
    for (const key of issues.keys()) { const id = sectionOfIssue(key); counts.set(id, (counts.get(id) ?? 0) + 1); }
    return counts;
  }, [issues]);
  const templateName = useCallback((id: string) => templates.list.find((template) => template.id === id)?.displayName ?? id, [templates.list]);
  const slots = useMemo(() => working ? imageSlots(working, templateName) : [], [working, templateName]);

  /* ---------- Editing ---------- */
  const update = useCallback((path: Path, value: unknown) => setWorking((current) => current && setAt(current, path, value)), []);
  const api = useMemo<EditorApi | undefined>(() => working && { content: working, issues, update, pickImage: (path, label) => setPicker({ path, label }) }, [working, issues, update]);
  const openSection = (id?: EditorSectionId) => setParams(id ? { section: id } : {}, { replace: true });

  /* ---------- Saving, publishing, discarding ---------- */
  const workingRef = useRef(working);
  workingRef.current = working;
  // A revision conflict stays as a banner with its Reload action; every other failure is a red toast.
  const handleWriteError = (cause: unknown, fallback: string, retry: () => void) => {
    if (cause instanceof ApiError && cause.status === 409 && cause.code === "HOMEPAGE_DRAFT_CONFLICT") setBanner({ tone: "conflict", text: cause.message });
    else notify.failure(cause, fallback, { retry });
  };
  const save = async (quiet = false): Promise<AdminHomepageDraftState | undefined> => {
    if (!server || !working) return;
    if (!valid) {
      notify.error("Fix the highlighted fields before saving.", { id: "form-errors" });
      document.querySelector<HTMLElement>("[aria-invalid=\"true\"]")?.focus();
      return;
    }
    const sent = working;
    setBusy("save"); setBanner(undefined);
    try {
      const state = await saveHomepageDraft(sent, server.revision);
      setServer(state);
      // Keep anything typed while the request was out.
      if (workingRef.current === sent) setWorking(toWorking(state.draft));
      if (!quiet) notify.success(state.hasDraft ? "Draft saved. The public homepage has not changed." : "Saved. The draft matches the published homepage.");
      return state;
    } catch (cause) { handleWriteError(cause, "The draft could not be saved.", () => void save(quiet)); return undefined; }
    finally { setBusy(undefined); }
  };
  const publish = async () => {
    setConfirm(undefined);
    if (!server || !working) return;
    let state: AdminHomepageDraftState | undefined = server;
    if (dirty) { state = await save(true); if (!state) return; }
    if (!state.hasDraft) { notify.info("There are no unpublished changes."); return; }
    setBusy("publish"); setBanner(undefined);
    try {
      const published = await publishHomepageDraft(state.revision);
      setServer(published);
      if (!workingRef.current || samePage(workingRef.current, state.draft)) setWorking(toWorking(published.draft));
      notify.success("Home page published. Visitors now see these changes.");
      void loadMedia();
    } catch (cause) { handleWriteError(cause, "The home page could not be published.", () => void publish()); }
    finally { setBusy(undefined); }
  };
  const discard = async () => {
    setConfirm(undefined);
    if (!server) return;
    if (!server.hasDraft) { setWorking(toWorking(server.draft)); notify.success("Unsaved changes discarded."); return; }
    setBusy("discard"); setBanner(undefined);
    try {
      const state = await discardHomepageDraft(server.revision);
      setServer(state); setWorking(toWorking(state.draft));
      notify.success("Draft discarded. The editor shows the published homepage again.");
      void loadMedia();
    } catch (cause) { handleWriteError(cause, "The draft could not be discarded.", () => void discard()); }
    finally { setBusy(undefined); }
  };
  const upload = async (file: File) => {
    const item = await uploadHomepageMedia(file);
    setMedia((current) => [item, ...current.filter((existing) => existing.id !== item.id)]);
    notify.success(`${item.fileName} uploaded.`);
    return item;
  };
  const deleteImage = async (item: AdminHomepageMedia) => {
    setConfirm(undefined);
    try { await deleteHomepageMedia(item.id); setMedia((current) => current.filter((existing) => existing.id !== item.id)); notify.success(`${item.fileName} deleted.`); }
    catch (cause) { notify.failure(cause, "The image could not be deleted.", { retry: () => void deleteImage(item) }); void loadMedia(); }
  };

  // Ctrl/Cmd+S saves the draft; leaving with unsaved changes asks first.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void saveRef.current(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  useEffect(() => { document.title = `${dirty ? "• " : ""}Home page editor · Ethio Sites`; }, [dirty]);

  /* ---------- Preview ---------- */
  const frameRef = useRef<HTMLIFrameElement>(null);
  // Counts "ready" messages: a frame that reloads (or remounts) asks again and is sent the content again.
  const [frameReadyCount, setFrameReadyCount] = useState(0);
  const frameReady = frameReadyCount > 0;
  const post = useCallback((message: PreviewMessage) => frameRef.current?.contentWindow?.postMessage(message, window.location.origin), []);
  useEffect(() => {
    const onMessage = (event: MessageEvent<PreviewMessage>) => {
      if (event.origin === window.location.origin && event.source === frameRef.current?.contentWindow && event.data?.type === "homepage-preview:ready") setFrameReadyCount((count) => count + 1);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => {
    if (!frameReadyCount || !working) return;
    const timer = window.setTimeout(() => post({ type: "homepage-preview:content", content: working }), 120);
    return () => window.clearTimeout(timer);
  }, [frameReadyCount, working, post]);
  useEffect(() => {
    const anchor = selected ? sectionMeta(selected).anchor : undefined;
    if (frameReady && anchor) { const timer = window.setTimeout(() => post({ type: "homepage-preview:scroll", anchor }), 200); return () => window.clearTimeout(timer); }
  }, [frameReadyCount, selected, post]);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setStage({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [server]);

  if (loadError && !server) return <div className="grid min-h-dvh place-items-center bg-background p-6"><div className="max-w-md rounded-card border border-danger/30 bg-card p-6 text-sm shadow-raised" role="alert"><p className="font-semibold text-foreground">The home page editor could not open.</p><p className="mt-1 text-muted-foreground">{loadError}</p><div className="mt-4 flex gap-2"><Button onClick={() => void load()}>Try again</Button><Link className="inline-flex min-h-10 items-center px-3 text-sm font-semibold text-foreground" to="/admin">Back to admin</Link></div></div></div>;
  if (!server || !working || !api) return <div className="grid min-h-dvh place-items-center bg-background text-sm text-muted-foreground" role="status"><span className="inline-flex items-center gap-2"><Loader2 className="animate-spin" size={16} />Loading the home page…</span></div>;

  const deviceInfo = DEVICES.find((item) => item.id === device)!;
  const frameWidth = device === "desktop" ? Math.max(1280, stage.width) : deviceInfo.width;
  const available = Math.max(1, stage.width - (device === "desktop" ? 0 : 48));
  const scale = Math.min(1, available / frameWidth);
  const frameHeight = Math.max(1, (stage.height - (device === "desktop" ? 0 : 48)) / scale);
  const visibility = working.sections.visibility;
  const featuredCount = working.featuredTemplates?.length ?? templates.libraryFeatured?.length ?? 0;
  const status = dirty
    ? { tone: "bg-warning", text: "Unsaved changes" }
    : server.hasDraft
      ? { tone: "bg-info", text: `Draft saved ${relativeTime(server.draftSavedAt)} · not published` }
      : { tone: "bg-success", text: server.publishedAt ? `Published ${relativeTime(server.publishedAt)} · no unpublished changes` : "Published · no unpublished changes" };
  const canPublish = (dirty || server.hasDraft) && valid && !busy;
  const featuredProblem = visibility.templates && working.featuredTemplates !== undefined && working.featuredTemplates.length === 0;
  const savedDraftSources = new Set(server.hasDraft ? homepageMediaSources(server.draft) : []);
  const publishedSources = new Set(homepageMediaSources(server.published));
  const pickerCurrent = picker ? getAt(working, picker.path) as HomepageImage | undefined : undefined;

  const sectionSub = (id: EditorSectionId) => {
    const errors = issueCount.get(id);
    if (errors) return { text: `${errors} field${errors === 1 ? " needs" : "s need"} attention`, warn: true };
    if (id === "templates") return featuredProblem ? { text: "No templates featured", warn: true } : { text: `${featuredCount} featured${visibility.templates ? "" : " · hidden"}`, warn: false };
    if (id === "images") { const missing = slots.filter((slot) => slot.image && !slot.image.decorative && !slot.image.alt.trim()).length; return missing ? { text: `${missing} missing alt text`, warn: true } : { text: `${slots.filter((slot) => slot.image).length} images`, warn: false }; }
    if (id === "footer") return { text: "Always shown", warn: false };
    const key = sectionMeta(id).visibility;
    return { text: key && !visibility[key] ? "Hidden" : "Shown", warn: false };
  };
  const visibilitySwitch = (id: EditorSectionId, size: "sm" | "md" = "md") => {
    const key = sectionMeta(id).visibility;
    if (!key) return null;
    return <Switch checked={visibility[key]} label={`Show ${sectionMeta(id).label} on the homepage`} onChange={(next) => update(["sections", "visibility", key], next)} size={size} />;
  };

  return <EditorContext.Provider value={api}>
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      {/* Top bar */}
      <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border bg-card px-3 sm:gap-3 sm:px-4">
        <Link className="inline-flex min-h-9 items-center gap-1.5 rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground" to="/admin"><ArrowLeft size={16} /><span className="hidden sm:inline">Back to admin</span></Link>
        <div className="min-w-0 border-l border-border pl-3">
          <h1 className="truncate text-sm font-semibold leading-5">Home page</h1>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground" role="status"><span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${status.tone}`} />{status.text}</p>
        </div>
        <div aria-label="Preview size" className="mx-auto hidden items-center rounded-control border border-border bg-surface-secondary p-0.5 md:inline-flex" role="group">
          {DEVICES.map((item) => <button aria-pressed={device === item.id} className={`inline-flex min-h-8 items-center gap-1.5 rounded-[6px] px-3 text-sm font-medium transition-colors ${device === item.id ? "bg-card text-foreground shadow-raised" : "text-muted-foreground hover:text-foreground"}`} key={item.id} onClick={() => setDevice(item.id)} type="button"><item.icon size={15} />{item.label}</button>)}
        </div>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 md:ml-0">
          <Button disabled={!dirty || Boolean(busy)} onClick={() => void save()} variant="secondary" title="Save draft (Ctrl+S)">{busy === "save" ? <Loader2 className="animate-spin" size={15} /> : <Save size={15} />}<span className="hidden sm:inline">Save draft</span></Button>
          <Button aria-pressed={previewOnly} onClick={() => setPreviewOnly((value) => !value)} variant="secondary">{previewOnly ? <X size={15} /> : <Eye size={15} />}<span className="hidden sm:inline">{previewOnly ? "Close preview" : "Preview"}</span></Button>
          <Button disabled={!canPublish} onClick={() => setConfirm("publish")}>{busy === "publish" ? <Loader2 className="animate-spin" size={15} /> : <Globe size={15} />}Publish</Button>
          <div className="relative">
            <button aria-expanded={menuOpen} aria-haspopup="menu" aria-label="More actions" className="inline-flex size-9 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => setMenuOpen((value) => !value)} type="button"><MoreHorizontal size={18} /></button>
            {menuOpen && <>
              <button aria-hidden="true" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} tabIndex={-1} type="button" />
              <div className="absolute right-0 top-full z-50 mt-1 w-64 overflow-hidden rounded-control border border-border bg-card py-1 shadow-overlay" role="menu">
                <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-40" disabled={!(dirty || server.hasDraft) || Boolean(busy)} onClick={() => { setMenuOpen(false); setConfirm("discard"); }} role="menuitem" type="button"><RotateCcw size={15} />{server.hasDraft ? "Discard draft" : "Discard unsaved changes"}</button>
                <a className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-muted" href="/" onClick={() => setMenuOpen(false)} rel="noreferrer" role="menuitem" target="_blank"><Globe size={15} />Open the public homepage</a>
              </div>
            </>}
          </div>
        </div>
      </header>

      {banner && <div className={`flex shrink-0 items-start gap-2 border-b px-4 py-2.5 text-sm ${banner.tone === "conflict" ? "border-warning/30 bg-warning-soft" : "border-danger/30 bg-danger-soft"}`} role="alert">
        <CircleAlert className={`mt-0.5 shrink-0 ${banner.tone === "conflict" ? "text-warning" : "text-danger"}`} size={16} />
        <p className="grow text-foreground">{banner.text}</p>
        {banner.tone === "conflict" && <button className="shrink-0 font-semibold text-foreground underline underline-offset-2" onClick={() => void load()} type="button">Reload (unsaved edits are lost)</button>}
        <button aria-label="Dismiss" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setBanner(undefined)} type="button"><X size={16} /></button>
      </div>}

      <div className="flex min-h-0 grow">
        {/* Preview */}
        <div className={`relative min-w-0 grow bg-[color-mix(in_oklab,var(--color-muted)_70%,transparent)] ${previewOnly ? "flex" : "hidden lg:flex"} flex-col`}>
          <div className="flex items-center justify-center gap-1 border-b border-border bg-card px-2 py-1.5 md:hidden" role="group" aria-label="Preview size">{DEVICES.map((item) => <button aria-pressed={device === item.id} className={`inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 text-xs font-medium ${device === item.id ? "bg-foreground text-background" : "text-muted-foreground"}`} key={item.id} onClick={() => setDevice(item.id)} type="button"><item.icon size={13} />{item.label}</button>)}</div>
          <div className="relative min-h-0 grow overflow-hidden" ref={stageRef}>
            <div className={`absolute ${device === "desktop" ? "left-0 top-0" : "left-1/2 top-6 -translate-x-1/2 overflow-hidden rounded-[22px] border-[6px] border-[#1d1d1f] bg-white shadow-overlay"}`} style={{ width: frameWidth * scale + (device === "desktop" ? 0 : 12), height: frameHeight * scale + (device === "desktop" ? 0 : 12) }}>
              <iframe className="block origin-top-left border-0 bg-white" ref={frameRef} src="/admin/homepage/preview" style={{ width: frameWidth, height: frameHeight, transform: `scale(${scale})` }} title={`Home page preview (${deviceInfo.label})`} />
            </div>
            {!frameReady && <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground" role="status"><span className="inline-flex items-center gap-2"><Loader2 className="animate-spin" size={16} />Loading preview…</span></div>}
          </div>
          <p className="shrink-0 border-t border-border bg-card px-3 py-1 text-center text-xs text-muted-foreground">Preview of the {dirty ? "unsaved" : server.hasDraft ? "saved draft" : "published"} home page · {deviceInfo.label}{device !== "desktop" ? ` ${deviceInfo.width}px` : ""}{scale < 1 ? ` · ${Math.round(scale * 100)}%` : ""}</p>
        </div>

        {/* Panel */}
        <aside aria-label="Home page sections" className={`min-h-0 w-full shrink-0 flex-col overflow-y-auto border-l border-border bg-card lg:w-[26rem] ${previewOnly ? "hidden" : "flex"}`}>
          {!selected ? <>
            <div className="px-4 pb-2 pt-5 sm:px-5"><h2 className="text-lg font-semibold">Sections</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">In page order. Switch a section off to hide it from the homepage.</p></div>
            {!valid && <p className="mx-4 mb-2 flex gap-2 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-5 text-foreground sm:mx-5"><CircleAlert className="mt-0.5 shrink-0 text-danger" size={14} />{issues.size} field{issues.size === 1 ? " needs" : "s need"} attention before the draft can be saved.</p>}
            <ul className="px-2 pb-4 sm:px-3">{EDITOR_SECTIONS.map((section) => {
              const Icon = ICONS[section.id];
              const sub = sectionSub(section.id);
              const hidden = section.visibility && !visibility[section.visibility];
              return <li className="flex items-center gap-1 rounded-control hover:bg-muted/60" key={section.id}>
                <button className="flex min-h-14 min-w-0 grow items-center gap-3 px-2 text-left focus-visible:outline-2 focus-visible:outline-ring" onClick={() => openSection(section.id)} type="button">
                  <Icon aria-hidden={true} className={hidden ? "text-muted-foreground/60" : "text-muted-foreground"} size={18} />
                  <span className="min-w-0 grow"><span className={`block truncate text-sm font-medium ${hidden ? "text-muted-foreground" : "text-foreground"}`}>{section.label}</span><span className={`block truncate text-xs ${sub.warn ? "font-medium text-warning" : "text-muted-foreground"}`}>{sub.text}</span></span>
                  {hidden && <EyeOff aria-label="Hidden" className="text-muted-foreground" size={14} />}
                  <ChevronRight aria-hidden="true" className="text-muted-foreground" size={16} />
                </button>
                <span className="w-12 shrink-0 pr-2 text-right">{visibilitySwitch(section.id)}</span>
              </li>;
            })}</ul>
          </> : <>
            <div className="sticky top-0 z-10 border-b border-border bg-card px-4 pb-3 pt-3 sm:px-5">
              <button className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground" onClick={() => openSection(undefined)} type="button"><ArrowLeft size={15} />All sections</button>
              <div className="mt-2 flex items-start gap-3">
                <div className="min-w-0 grow"><h2 className="text-lg font-semibold">{sectionMeta(selected).label}</h2><p className="mt-0.5 text-sm leading-5 text-muted-foreground">{sectionMeta(selected).description}</p></div>
                {visibilitySwitch(selected)}
              </div>
              {selected !== "images" && <button className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground" onClick={() => setConfirm({ reset: selected })} type="button"><RotateCcw size={12} />Reset section to the original design</button>}
            </div>
            <div className="pb-10">
              {selected === "hero" && <HeroForm templates={templates.list} />}
              {selected === "categories" && <CategoriesForm />}
              {selected === "templates" && <FeaturedTemplatesPanel error={templates.error} libraryFeatured={templates.libraryFeatured} loading={templates.loading} publicTemplates={templates.list} />}
              {selected === "steps" && <StepsForm templates={templates.list} />}
              {selected === "features" && <FeaturesForm />}
              {selected === "pricing" && <PricingForm />}
              {selected === "trust" && <TrustForm />}
              {selected === "faq" && <FaqForm />}
              {selected === "contact" && <ContactForm />}
              {selected === "cta" && <CtaForm />}
              {selected === "footer" && <FooterForm />}
              {selected === "images" && <ImagesPanel media={media} mediaError={mediaError} onDelete={(item) => setConfirm({ deleteImage: item })} onOpenSlot={(slot) => setPicker({ path: slot.path, label: slot.label })} onUpload={upload} publishedSources={publishedSources} savedDraftSources={savedDraftSources} slots={slots} />}
            </div>
          </>}
        </aside>
      </div>
    </div>

    {picker && <ImagePickerDialog current={pickerCurrent} label={picker.label} media={media} onChoose={(src) => {
      const previous = pickerCurrent;
      update(picker.path, previous ? { ...previous, src } : { src, alt: "", decorative: true });
      setPicker(undefined);
    }} onClose={() => setPicker(undefined)} onUpload={upload} />}

    {confirm === "publish" && <Modal description="Visitors will see these changes on the public homepage straight away." footer={<><Button onClick={() => setConfirm(undefined)} variant="secondary">Cancel</Button><Button disabled={featuredProblem} onClick={() => void publish()}><Globe size={15} />Publish</Button></>} onClose={() => setConfirm(undefined)} title="Publish the home page?">
      <div className="flex flex-col gap-3 px-5 py-4 text-sm">
        {(() => { const parts = changedParts(toWorking(server.published), working); return parts.length ? <div><p className="font-medium text-foreground">Changed:</p><ul className="mt-1.5 flex flex-wrap gap-1.5">{parts.map((part) => <li className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground" key={part}>{part}</li>)}</ul></div> : null; })()}
        {dirty && <p className="text-muted-foreground">Your unsaved changes are saved to the draft first.</p>}
        {featuredProblem && <p className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-foreground" role="alert">Feature at least one template, or hide the Featured templates section, before publishing.</p>}
      </div>
    </Modal>}
    {confirm === "discard" && <Modal description={server.hasDraft ? "This removes the saved draft and any unsaved edits. The published homepage is not changed." : "This removes the edits you have not saved. The published homepage is not changed."} footer={<><Button onClick={() => setConfirm(undefined)} variant="secondary">Keep editing</Button><Button onClick={() => void discard()} variant="destructive"><RotateCcw size={15} />{server.hasDraft ? "Discard draft" : "Discard changes"}</Button></>} onClose={() => setConfirm(undefined)} title={server.hasDraft ? "Discard the draft?" : "Discard unsaved changes?"}><div /></Modal>}
    {typeof confirm === "object" && "reset" in confirm && <Modal description={`${sectionMeta(confirm.reset).label} goes back to the homepage's original design and text. Only the editor changes: save the draft and publish to apply it, or discard to undo.`} footer={<><Button onClick={() => setConfirm(undefined)} variant="secondary">Cancel</Button><Button onClick={() => { setWorking((current) => current && resetSection(current, confirm.reset)); setConfirm(undefined); notify.success(`${sectionMeta(confirm.reset).label} reset in the editor.`); }}><RotateCcw size={15} />Reset section</Button></>} onClose={() => setConfirm(undefined)} title={`Reset ${sectionMeta(confirm.reset).label}?`}><div /></Modal>}
    {typeof confirm === "object" && "deleteImage" in confirm && <Modal description="The image is removed from the library. This cannot be undone." footer={<><Button onClick={() => setConfirm(undefined)} variant="secondary">Cancel</Button><Button onClick={() => void deleteImage(confirm.deleteImage)} variant="destructive">Delete image</Button></>} onClose={() => setConfirm(undefined)} title={`Delete ${confirm.deleteImage.fileName}?`}><div /></Modal>}
  </EditorContext.Provider>;
}
