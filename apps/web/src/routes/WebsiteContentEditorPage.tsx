import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import { ArrowDown, ArrowUp, CircleHelp, Eye, Globe, House, ImagePlus, Maximize2, Minimize2, Monitor, Plus, RefreshCw, Save, Smartphone, Tablet } from "lucide-react";
import {
  CafeWebsiteContentV2Schema,
  CafeWebsiteContentV3Schema,
  CafeWebsiteEditorContentV3Schema,
  CafeMenuCategorySchema,
  CafeMenuItemSchema,
  UpdateWebsiteEditorInputSchema,
  upgradeCafeWebsiteContent,
  upgradeCafeWebsiteContentV2,
  type CafeWebsiteAnyContent,
  type CafeWebsiteContentV2,
  type CafeWebsiteContentV3,
  type CafeTemplateDesignId,
  SharedWebsiteContentV1Schema,
} from "@habesha/contracts";
import type { CustomerDashboard, Product, ProductCategory, WebsiteEditorAccess, WebsiteEditorData, WebsiteMediaAsset, WebsitePublication } from "@habesha/contracts";
import { fetchWebsiteEditorAccess, fetchWebsiteEditorData, fetchWebsiteMedia, fetchWebsiteProducts, fetchWebsitePublication, publishWebsite, updateWebsiteEditorContent, uploadWebsiteMedia, deleteWebsiteMedia } from "@/features/websites/websiteApi";
import { FREE_DRAFT_MEDIA_LIMITS, PersonalWebsiteContentV1Schema } from "@habesha/contracts";
import { PersonalWebsiteContentEditor } from "@/routes/PersonalWebsiteContentEditor";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { addBuilderSection, addFaqQuestion, addPageContentSection, getEditorPreviewPath, moveArrayItem } from "@/features/websites/websiteBuilderModel";
import { getTemplate } from "@/templates/registry";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { CafePreviewFrame, type PreviewFocus } from "@/templates/cafe/CafePreviewFrame";
import { BuiltInCafeRendererAdapter } from "@/templates/cafe/BuiltInCafeRendererAdapter";
import { EcommerceBrutalistCafeAdapter } from "@/templates/ecommerce/EcommerceBrutalistRenderer";
import { TemplateStudio } from "@/features/templateStudio/TemplateStudio";
import { studioSkinFor } from "@/features/templateStudio/studioSkins";
import { previewDevicePresets, previewFrame, type PreviewDevice } from "@/templates/cafe/previewScale";
import { PageEditorPanel } from "@/features/websites/PageEditorPanel";
import { EditorNavigation, type EditorToolPage } from "@/features/websites/EditorNavigation";
import { MenuEditorPanel } from "@/features/websites/MenuEditorPanel";
import { MapLocationPicker } from "@/features/websites/MapLocationPicker";
import { ApiError } from "@/lib/apiClient";
import { FaqEditorPanel } from "@/features/websites/FaqEditorPanel";
import { GalleryEditorPanel } from "@/features/websites/GalleryEditorPanel";
import { cafeReferenceImages } from "@/features/websites/cafeReferenceImages";
import { LatestRequest } from "@/features/websites/latestRequest";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { runSingleFlight } from "@/features/websites/singleFlight";
import { failureMessage, notify } from "@/lib/notify";
import type { GeneratedTemplate } from "@habesha/contracts";
import { fetchCustomerDashboard, fetchPublicGeneratedTemplates } from "@/features/customer/customerApi";
import { fetchPublicTemplateVisibility, type PublicTemplateVisibility } from "@/features/admin/templateVisibilityApi";
import { RestaurantSharedEditor } from "@/routes/RestaurantSharedEditor";
import { isCafeFamilyContent, type CafeFamilyContent } from "@/features/websites/websiteContentFamily";
import { CustomerCatalogStudio, opensInCatalogStudio } from "@/features/catalogStudio/CatalogStudioHosts";
import { MotionPreferenceField } from "@/features/websites/MotionPreferenceField";
import { GuidedTour } from "@/features/guidance/GuidedTour";
import { useEditorTour, workspaceTourSteps } from "@/features/guidance/editorTour";
import { guidance } from "@/content/guidance";
import { freeDraftLimitMessage, SeePlansLink } from "@/features/customer/freeDraftLimits";
import { ColorCombinationsPanel } from "@/features/websites/ColorCombinationsPanel";
import { localDateTimeToIso, splitLocalDateTime, WebsiteExpirationPicker } from "@/components/WebsiteExpirationPicker";
import { colorAlternatives, matchesOriginalColorCombination, originalColorCombination } from "@/features/websites/templateColorCombinations";

type Section = CafeWebsiteContentV2["presentation"]["sections"][number];
type SectionType = Section["type"];
type MenuItem = NonNullable<CafeWebsiteContentV3["menu"]>["categories"][number]["items"][number];
type MenuCategory = NonNullable<CafeWebsiteContentV3["menu"]>["categories"][number];
type Device = PreviewDevice;
type UploadFeedback = { key: string; file: File; status: "uploading" | "uploaded" | "failed"; error?: string; upgrade?: boolean };
const baseFields = { home: "hero", menu: "menu", about: "about", gallery: "gallery", contact: "contact" } as const;
const editorToolbarControlClass = "h-10 min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50";
const sectionOptionsTitle = (type: SectionType) => ({ home: "Hero", menu: "Menu", about: "About", gallery: "Gallery", contact: "Contact", faq: "FAQ", custom: "Custom content" })[type];
const designs = builtInTemplateCatalog
  .filter((template) => template.category === "cafe-bakery")
  .map((template) => ({ id: template.id as CafeTemplateDesignId, name: template.displayName, detail: template.description }));
const fonts = [
  { id: "contemporary-editorial", name: "Editorial Serif & Clean Sans", description: "Warm, expressive serif headings paired with clear modern body text.", heading: "\"Fraunces\", Georgia, serif", body: "\"Plus Jakarta Sans\", sans-serif" },
  { id: "elegant-serif", name: "Classic Bistro Heritage", description: "Timeless café display lettering with approachable reading comfort.", heading: "\"Playfair Display\", Georgia, serif", body: "\"DM Sans\", sans-serif" },
  { id: "modern-sans", name: "Modern Contemporary", description: "Clean architectural sans-serif hierarchy for urban coffee bars.", heading: "\"Plus Jakarta Sans\", sans-serif", body: "\"Manrope\", sans-serif" },
  { id: "refined-hospitality", name: "Refined Hospitality", description: "Graceful high-contrast display serif suited to dining rooms.", heading: "\"Cormorant Garamond\", Georgia, serif", body: "\"DM Sans\", sans-serif" },
] as const;
const mediaAccept = "image/jpeg,image/png,image/webp";
const fieldClass = "mt-1 w-full editor-field-control rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
const cx = (...classes: (string | false | undefined)[]) => classes.filter(Boolean).join(" ");
const clone = <T,>(value: T): T => structuredClone(value);
const validHex = (value: string) => /^#[0-9a-f]{6}$/iu.test(value);

function BrandColorControl({ label, description, value, onChange }: { label: string; description: string; value: string; onChange: (value: string) => void }) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  const valid = validHex(hex);
  return <label className="grid min-w-0 gap-2 rounded-lg border border-border p-3">
    <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted-foreground">{description}</span></span>
    <span className="flex min-w-0 items-center gap-2">
      <input aria-label={`${label} color picker`} className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-1" onChange={(event) => { setHex(event.target.value.toUpperCase()); onChange(event.target.value.toUpperCase()); }} type="color" value={valid ? hex : value} />
      <input aria-label={`${label} HEX value`} aria-invalid={!valid} className={cx(fieldClass, "mt-0 min-w-0 font-mono uppercase")} maxLength={7} onBlur={() => { if (!validHex(hex)) setHex(value); }} onChange={(event) => { const next = event.target.value.toUpperCase(); setHex(next); if (validHex(next)) onChange(next); }} pattern="^#[0-9A-Fa-f]{6}$" value={hex} />
    </span>
    {!valid && <span className="text-xs text-destructive">Enter a HEX color in #RRGGBB format.</span>}
  </label>;
}

/** Editor data whose content is café content; personal and shared sites use their own editors. */
type CafeWebsiteEditorData = WebsiteEditorData & { content: CafeFamilyContent<WebsiteEditorData["content"]> };
const NOT_CAFE_CONTENT_MESSAGE = "This website does not use the café editor. Reload the page to open its editor.";

function isCafeEditorData(data: WebsiteEditorData): data is CafeWebsiteEditorData {
  return isCafeFamilyContent(data.content);
}

function normalizeContent(content: CafeWebsiteAnyContent): CafeWebsiteContentV3 {
  const normalized = content.templateVersion === "3" ? CafeWebsiteContentV3Schema.parse(content) : upgradeCafeWebsiteContentV2(content.templateVersion === "2" ? CafeWebsiteContentV2Schema.parse(content) : upgradeCafeWebsiteContent(content));
  normalized.menu ??= { title: "Our menu", categories: [] };
  normalized.about ??= { title: "Our story", story: "" };
  normalized.gallery ??= { title: "Inside our café", images: [] };
  normalized.contact ??= {};
  normalized.presentation.visibleSections.hero = true;
  normalized.presentation.sections = normalized.presentation.sections.map((section) => section.type === "home" ? { ...section, visible: true } : section);
  return normalized;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block text-sm font-medium">{label}{children}{hint && <span className="mt-1 block text-xs font-normal leading-5 text-muted-foreground">{hint}</span>}</label>;
}

function FeaturedMenuItemRow({ websiteId, category, item, onToggle }: { websiteId: string; category: MenuCategory; item: MenuItem; onToggle: () => void }) {
  const imageUrl = item.imageUrl?.startsWith("/media/") ? `/api/v1/websites/${encodeURIComponent(websiteId)}/media/${item.imageUrl.slice(7)}` : item.imageUrl;
  return <article className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-raised sm:flex-nowrap sm:p-4">
    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted sm:h-16 sm:w-16">{imageUrl ? <img className="h-full w-full object-cover" src={imageUrl} alt={item.imageAlt ?? item.name} /> : <span className="grid h-full place-items-center px-1 text-center text-xs text-muted-foreground">No image</span>}</div>
    <div className="min-w-0 flex-1"><h4 className="truncate text-sm font-semibold text-foreground sm:text-base">{item.name}</h4><p className="mt-1 text-xs text-muted-foreground">{category.name} · {item.price.amount} {item.price.currency}</p></div>
    <button type="button" role="switch" aria-checked={item.featured} onClick={onToggle} className={cx("inline-flex min-h-9 min-w-24 items-center justify-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", item.featured ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-muted/40 text-muted-foreground hover:bg-muted")}><span className="mr-1.5" aria-hidden="true">{item.featured ? "✓" : "○"}</span>{item.featured ? "Featured ON" : "Featured OFF"}</button>
  </article>;
}

function ImagePicker({ assets, websiteId, currentUrl, currentAlt, onChoose, onClear, uploadControl }: { assets: WebsiteMediaAsset[]; websiteId: string; currentUrl?: string; currentAlt?: string; onChoose: (asset: WebsiteMediaAsset, alt: string) => void; onClear?: () => void; uploadControl?: ReactNode }) {
  const preview = currentUrl?.startsWith("/media/") ? `/api/v1/websites/${encodeURIComponent(websiteId)}/media/${currentUrl.slice(7)}` : currentUrl;
  return <div className="editor-image-picker space-y-3 rounded-xl border border-border bg-muted/20 p-3">
    {preview ? <img className="aspect-video max-h-56 w-full rounded-lg bg-muted object-cover" src={preview} alt={currentAlt || "Selected image preview"} onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} /> : <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No image selected.</p>}
    {currentUrl && <Field label="Image description (alt text)"><input className={fieldClass} maxLength={300} value={currentAlt ?? ""} onChange={(event) => onChoose(assets.find((asset) => asset.imageUrl === currentUrl) ?? ({ imageUrl: currentUrl } as WebsiteMediaAsset), event.target.value)} /></Field>}
    {currentUrl && <p className="text-xs text-muted-foreground">Image: {assets.find((asset) => asset.imageUrl === currentUrl)?.originalFilename ?? cafeReferenceImages.find((image) => image.url === currentUrl)?.name ?? "Selected image"}</p>}
    {uploadControl}
    <details open className="rounded-lg border border-border/70 bg-background/50 p-3"><summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">Curated café photographs</summary><p className="my-2 text-xs text-muted-foreground">Optional reference photos. Selecting one stores its local image URL in this website draft.</p><div className="editor-image-grid grid grid-cols-2 gap-3 sm:grid-cols-3">{cafeReferenceImages.map((image) => <button key={image.id} aria-pressed={image.url === currentUrl} className={cx("group overflow-hidden rounded-xl border text-left transition hover:-translate-y-0.5 hover:shadow-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", image.url === currentUrl ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/60")} onClick={() => onChoose({ imageUrl: image.url } as WebsiteMediaAsset, image.alt)} type="button"><img className="aspect-[4/3] w-full bg-muted object-cover transition group-hover:scale-[1.02]" src={image.url} alt={image.alt} /><span className="block px-2 py-2 text-xs font-medium leading-4">{image.name}</span></button>)}</div></details>
    {assets.length > 0 && <div><h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Choose from your image library</h4><div className="editor-image-grid grid gap-2">{assets.map((asset) => { const selected = asset.imageUrl === currentUrl; return <button key={asset.id} aria-pressed={selected} className={cx("overflow-hidden rounded-lg border text-left", selected ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/50")} onClick={() => onChoose(asset, selected ? currentAlt ?? "" : asset.originalFilename?.replace(/\.[^.]+$/u, "") || "Describe this image")} type="button"><img className="aspect-square w-full bg-muted object-cover" src={`/api/v1/websites/${encodeURIComponent(websiteId)}/media/${asset.id}`} alt={asset.originalFilename ?? "Uploaded image"} /><span className="block truncate p-1.5 text-xs">{asset.originalFilename ?? "Uploaded image"}</span></button>; })}</div></div>}
    {onClear && currentUrl && <button className="mt-2 inline-flex min-h-10 items-center justify-center rounded-lg border border-destructive/30 px-3 text-sm font-medium text-destructive hover:bg-destructive/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={onClear} type="button">Remove selected image</button>}
  </div>;
}

export function WebsiteContentEditorPage() {
  const { websiteId = "" } = useParams();
  const [initialData, setInitialData] = useState<WebsiteEditorData>();
  const [loadedWebsiteId, setLoadedWebsiteId] = useState<string>();
  const [initialPublication, setInitialPublication] = useState<WebsitePublication>();
  const [dispatchError, setDispatchError] = useState("");
  useEffect(() => {
    let active = true;
    setDispatchError("");
    void Promise.all([fetchWebsiteEditorData(websiteId), fetchWebsitePublication(websiteId)]).then(([data, publication]) => { if (active) { setInitialData(data); setInitialPublication(publication); setLoadedWebsiteId(websiteId); } }).catch((cause: unknown) => { if (active) setDispatchError(cause instanceof Error ? cause.message : "The editor could not be loaded."); });
    return () => { active = false; };
  }, [websiteId]);
  if (!initialData || !initialPublication || loadedWebsiteId !== websiteId) return <main className="mx-auto max-w-3xl p-6">{dispatchError ? <p role="alert" className="rounded-lg bg-danger-soft p-4 text-sm text-danger">{dispatchError}</p> : <p role="status" className="text-sm text-muted-foreground">Loading website editor…</p>}</main>;
  if (opensInCatalogStudio(initialData.catalogTemplateId, initialData.content)) return <CustomerCatalogStudio key={websiteId} initial={initialData} initialPublication={initialPublication} websiteId={websiteId}/>;
  if (PersonalWebsiteContentV1Schema.safeParse(initialData.content).success) return <PersonalWebsiteContentEditor key={websiteId} initial={initialData} initialPublication={initialPublication} websiteId={websiteId}/>;
  if (SharedWebsiteContentV1Schema.safeParse(initialData.content).success) return <RestaurantSharedEditor key={websiteId} initial={initialData} initialPublication={initialPublication} websiteId={websiteId}/>;
  return <CafeWebsiteContentEditorPage/>;
}

function CafeWebsiteContentEditorPage() {
  const { websiteId = "" } = useParams();
  const location = useLocation();
  const customerRoute = location.pathname.startsWith("/customer/");
  const [record, setRecord] = useState<CafeWebsiteEditorData>();
  const [access, setAccess] = useState<WebsiteEditorAccess>();
  const [lifecycleAccess, setLifecycleAccess] = useState<CustomerDashboard["websites"][number]["access"]>();
  const [content, setContent] = useState<CafeWebsiteContentV3>();
  const [media, setMedia] = useState<WebsiteMediaAsset[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [productCategories, setProductCategories] = useState<ProductCategory[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [generatedTemplates, setGeneratedTemplates] = useState<GeneratedTemplate[]>([]);
  const [generatedTemplatesLoading, setGeneratedTemplatesLoading] = useState(true);
  const [generatedTemplatesError, setGeneratedTemplatesError] = useState("");
  const [templateVisibility, setTemplateVisibility] = useState<PublicTemplateVisibility[]>([]);
  const [templateVisibilityError, setTemplateVisibilityError] = useState("");
  const [selectedGeneratedTemplateId, setSelectedGeneratedTemplateId] = useState<string | null | undefined>();
  const [selectedPageId, setSelectedPageId] = useState("home");
  const [publication, setPublication] = useState<WebsitePublication>();
  const [expiresOn, setExpiresOn] = useState("");
  const [expiresAtTime, setExpiresAtTime] = useState("23:59");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<UploadFeedback[]>([]);
  // Inline only for what must stay on screen: a load failure and a revision conflict (both offer Reload). Other failures are toasts.
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [publishSaveWarning, setPublishSaveWarning] = useState(false);
  const [saveButtonHighlighted, setSaveButtonHighlighted] = useState(false);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState<"draft" | "published">("draft");
  const [device, setDevice] = useState<Device>("desktop");
  const [previewNavigatedPath, setPreviewNavigatedPath] = useState<string>();
  const [previewFocus, setPreviewFocus] = useState<PreviewFocus>();
  const [previewRefreshVersion, setPreviewRefreshVersion] = useState(0);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const [editorNavigationCollapsed, setEditorNavigationCollapsed] = useState(false);

  const [selected, setSelected] = useState("home");
  const [toolPage, setToolPage] = useState<EditorToolPage>();
  const [menuItemEditor, setMenuItemEditor] = useState<{ categoryId: string; item: MenuItem; isNew: boolean }>();
  const [menuCategoryEditor, setMenuCategoryEditor] = useState<{ categoryId?: string; name: string; description: string }>();
  const [mobileMode, setMobileMode] = useState<"edit" | "preview">("edit");

  const latestLoad = useRef(new LatestRequest());
  const activeLoad = useRef<AbortController | undefined>(undefined);
  const publishInFlight = useRef(false);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const saveHighlightTimeout = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!customerRoute) { setLifecycleAccess(undefined); return; }
    let active = true;
    setLifecycleAccess(undefined);
    const refreshLifecycleAccess = () => {
      if (document.visibilityState !== "visible") return;
      void fetchCustomerDashboard().then((dashboard) => {
        if (active) setLifecycleAccess(dashboard.websites.find((website) => website.id === websiteId)?.access);
      }).catch(() => { /* Save and publish APIs continue enforcing current lifecycle access. */ });
    };
    refreshLifecycleAccess();
    const interval = window.setInterval(refreshLifecycleAccess, 60_000);
    window.addEventListener("focus", refreshLifecycleAccess);
    document.addEventListener("visibilitychange", refreshLifecycleAccess);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", refreshLifecycleAccess); document.removeEventListener("visibilitychange", refreshLifecycleAccess); };
  }, [customerRoute, websiteId]);
  useEffect(() => () => { if (saveHighlightTimeout.current) window.clearTimeout(saveHighlightTimeout.current); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setGeneratedTemplatesLoading(true);
    void Promise.all([fetchPublicGeneratedTemplates(controller.signal), fetchPublicTemplateVisibility(controller.signal)]).then(([generated, visibility]) => { setGeneratedTemplates(generated); setTemplateVisibility(visibility); }).catch((cause: unknown) => { if (!controller.signal.aborted) { const message = cause instanceof Error ? cause.message : "Available templates could not be loaded."; setGeneratedTemplatesError(message); setTemplateVisibilityError(message); } }).finally(() => { if (!controller.signal.aborted) setGeneratedTemplatesLoading(false); });
    return () => controller.abort();
  }, []);
  const loadCatalog = useCallback(async (signal?: AbortSignal) => {
    setCatalogLoading(true); setCatalogError(""); setProducts([]); setProductCategories([]);
    try { const catalog = await fetchWebsiteProducts(websiteId, signal); if (signal?.aborted) return; setProducts(catalog.products); setProductCategories(catalog.categories); }
    catch (cause) { if (signal?.aborted) return; setCatalogError(cause instanceof Error ? cause.message : "The product catalog could not be loaded."); }
    finally { if (!signal?.aborted) setCatalogLoading(false); }
  }, [websiteId]);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(""); setRecord(undefined); setContent(undefined); setAccess(undefined); setMedia([]); setPublication(undefined);
    void loadCatalog(signal);
    try {
      const [data, assets, published, websiteAccess] = await Promise.all([fetchWebsiteEditorData(websiteId, signal), fetchWebsiteMedia(websiteId, signal), fetchWebsitePublication(websiteId, signal), fetchWebsiteEditorAccess(websiteId, signal)]);
      if (signal?.aborted || (activeLoad.current && !latestLoad.current.isCurrent(activeLoad.current))) return;
      if (!isCafeEditorData(data)) throw new Error(NOT_CAFE_CONTENT_MESSAGE);
      const normalized = normalizeContent(data.content);
      const expiryFields = splitLocalDateTime(data.expiresAt);
      setRecord(data); setAccess(websiteAccess); setContent(normalized); setSelectedGeneratedTemplateId(undefined); setSelectedPageId("home"); setSelected(normalized.presentation.sections.some((section) => section.type === "menu") ? "menu" : "home"); setToolPage(undefined); setExpiresOn(expiryFields.date); setExpiresAtTime(expiryFields.time); setMedia(assets); setPublication(published);
      if (!published.publishedVersionId) setPreviewMode("draft");
    } catch (cause) { if (!signal?.aborted && (!activeLoad.current || latestLoad.current.isCurrent(activeLoad.current))) setError(cause instanceof Error ? cause.message : "The editor could not be loaded."); }
    finally { if (!signal?.aborted && (!activeLoad.current || latestLoad.current.isCurrent(activeLoad.current))) setLoading(false); }
  }, [customerRoute, loadCatalog, websiteId]);
  useEffect(() => { const controller = latestLoad.current.begin(); activeLoad.current = controller; void load(controller.signal); return () => { latestLoad.current.cancel(controller); if (activeLoad.current === controller) activeLoad.current = undefined; }; }, [load]);
  useEffect(() => {
    if (!previewExpanded) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setPreviewExpanded(false); };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [previewExpanded]);
  const recordExpiryFields = splitLocalDateTime(record?.expiresAt);
  const expirationChanged = expiresOn !== recordExpiryFields.date || expiresAtTime !== recordExpiryFields.time;
  const dirty = Boolean(record && content && (selectedGeneratedTemplateId !== undefined || record.content.templateVersion !== "3" || JSON.stringify(normalizeContent(record.content)) !== JSON.stringify(content) || (!customerRoute && expirationChanged)));
  useEffect(() => {
    if (dirty) return;
    setPublishSaveWarning(false);
    setSaveButtonHighlighted(false);
    if (saveHighlightTimeout.current) window.clearTimeout(saveHighlightTimeout.current);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const warnOnNavigation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      const signOut = event.target.closest<HTMLButtonElement>("[data-admin-signout]");
      if (!anchor && !signOut || anchor?.hasAttribute("download") || anchor?.target === "_blank") return;
      if (anchor) { const target = new URL(anchor.href, window.location.href); if (target.origin === window.location.origin && target.pathname === window.location.pathname && target.search === window.location.search) return; }
      if (!window.confirm("You have unsaved changes. Leave this editor and discard them?")) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    window.addEventListener("beforeunload", warn); document.addEventListener("click", warnOnNavigation, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", warnOnNavigation, true); };
  }, [dirty]);

  const update = (change: (draft: CafeWebsiteContentV3) => void) => setContent((current) => {
    if (!current) return current;
    const draft = clone(current); change(draft);
    const home = draft.pages.find((page) => page.id === "home");
    if (home) {
      const previous = new Map(home.sections.map((section) => [section.id, section]));
      home.sections = draft.presentation.sections.map((section) => ({ id: section.id, title: section.title, body: previous.get(section.id)?.body ?? "", visible: section.visible }));
      const otherPages = draft.navigation.filter((item) => item.pageId !== "home");
      draft.navigation = [...draft.presentation.sections.map((section, order) => ({ id: `home-${section.id}`, label: section.navLabel, destinationType: (section.type === "home" ? "page" : "section") as "page" | "section", pageId: "home", ...(section.type === "home" ? {} : { sectionId: section.id }), visible: section.visible, order })), ...otherPages];
    }
    return draft;
  });
  const selectedSection = content?.presentation.sections.find((section) => section.id === selected);
  const selectedCustom = content?.customSections?.find((section) => section.id === selected);
  const previewContent = useMemo(() => {
    if (previewMode === "published" && publication?.publishedContent && isCafeFamilyContent(publication.publishedContent)) return publication.publishedContent;
    if (content?.templateVersion === "3") return { ...content, productCatalog: { ...content.productCatalog, categories: productCategories, products: products.filter((product) => product.publicationStatus === "published") } };
    return content;
  }, [content, previewMode, publication, products, productCategories]);
  const template = getTemplate("cafe", previewContent?.templateVersion ?? "3");
  const previewGeneratedDesignConfig = selectedGeneratedTemplateId && selectedGeneratedTemplateId !== null
    ? generatedTemplates.find((entry) => entry.templateId === selectedGeneratedTemplateId)?.designConfig
    : selectedGeneratedTemplateId === null ? undefined : record?.generatedDesignConfig ?? undefined;
  const previewUsesNewBuiltIn = !previewGeneratedDesignConfig && previewContent?.templateVersion === "3" && (previewContent.presentation.design === "cafe-urban" || previewContent.presentation.design === "cafe-heritage" || previewContent.presentation.design === "butter-crumb");
  const previewRenderer = record?.catalogTemplateId === "ecommerce-brutalist"
    ? EcommerceBrutalistCafeAdapter
    : previewUsesNewBuiltIn ? BuiltInCafeRendererAdapter : template?.renderer;
  const publishedPreviewAvailable = Boolean(publication?.publishedVersionId && publication.publishedContent);
  const publicUrl = record ? getPublicWebsiteUrl(record.slug) : "";
  const membershipRole = access?.role ?? "viewer";
  const canEdit = membershipRole !== "viewer" && (!customerRoute || lifecycleAccess?.editing.available === true);
  const canPublish = (membershipRole === "admin" || membershipRole === "owner") && (!customerRoute || lifecycleAccess?.publishing.available === true);
  const canManageWebsiteSettings = membershipRole === "admin" || membershipRole === "owner";
  const entitlement = (key: "custom_pages" | "advanced_design" | "menu_item_limit" | "menu_category_limit" | "gallery_image_limit") => access?.entitlements?.features.find((feature) => feature.key === key)?.value;
  const canCreatePages = membershipRole === "admin" || entitlement("custom_pages") === true;
  const advancedDesignAvailable = membershipRole === "admin" || entitlement("advanced_design") === true;
  const itemLimitValue = entitlement("menu_item_limit");
  const itemLimit = typeof itemLimitValue === "number" ? itemLimitValue : null;
  const categoryLimitValue = entitlement("menu_category_limit");
  const categoryLimit = typeof categoryLimitValue === "number" ? categoryLimitValue : null;
  const galleryLimitValue = entitlement("gallery_image_limit");
  const galleryLimit = typeof galleryLimitValue === "number" ? galleryLimitValue : null;
  const menuItemUsage = (content?.menu?.categories.reduce((total, category) => total + category.items.length, 0) ?? 0) + products.length;
  const menuCategoryUsage = (content?.menu?.categories.length ?? 0) + productCategories.length;
  const canAddCategory = categoryLimit === null || menuCategoryUsage < categoryLimit;
  const selectedPage = content?.pages.find((page) => page.id === selectedPageId);
  const editorPreviewRoutePath = getEditorPreviewPath(publicUrl, selectedSection?.type === "menu" ? "menu" : toolPage === "pages" ? "pages" : undefined, selectedPage?.slug);
  const previewRoutePath = previewNavigatedPath ?? editorPreviewRoutePath;
  const previewAddress = publicUrl ? new URL(previewRoutePath, publicUrl).href : previewRoutePath;
  const previewBasePath = record ? `/site/${record.slug}` : "";
  const navigatePreview = useCallback((path: string) => setPreviewNavigatedPath(path), []);
  const needsLegacyUpgrade = record?.content.templateVersion !== "3";
  // Template-studio designs run their own tour; this one is for the general editor below.
  const opensInTemplateStudio = Boolean(content && studioSkinFor(content.presentation.design) && !needsLegacyUpgrade && record?.catalogTemplateId !== "ecommerce-brutalist" && !record?.generatedDesignConfig && selectedGeneratedTemplateId === undefined);
  const tour = useEditorTour(customerRoute && canEdit && Boolean(record) && !opensInTemplateStudio);
  const tourSteps = useMemo(() => workspaceTourSteps({ showEditor: () => setMobileMode("edit") }), []);
  const sectionLabels: Record<string, string> = { home: "Hero", "featured-menu-items": "Featured Menu Items", about: "About", gallery: "Gallery", contact: "Contact", menu: "Menu" };
  const toolLabels: Partial<Record<EditorToolPage, string>> = { pages: selectedPage?.title ?? "Pages", appearance: "Design", templates: "Design", seo: "SEO & Social", settings: "Website Details", images: "Image Library" };
  const breadcrumb = toolPage ? toolLabels[toolPage] ?? "Website" : selected === "home-page" ? "Home" : selectedSection?.type === "menu" ? "Menu" : `${selectedPage?.title ?? "Home"} / ${sectionLabels[selected] ?? selectedSection?.title ?? selectedCustom?.title ?? "Section"}`;

  const closeDedicatedEditor = () => { setMenuItemEditor(undefined); setMenuCategoryEditor(undefined); };
  const selectTool = (page: Exclude<EditorToolPage, "pages">) => { closeDedicatedEditor(); setPreviewNavigatedPath(undefined); setToolPage(page); setSelected(""); setMobileMode("edit"); };
  const createPage = () => {
    if (!canCreatePages) { setNotice("Custom pages are included with eligible plans. Your existing pages and content remain available."); return; }
    const title = window.prompt("New page title"); if (!title?.trim()) return;
    const slug = title.trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/gu, "").replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
    if (!slug || ["products", "api", "assets", "media", "site"].includes(slug) || content?.pages.some((page) => page.slug === slug)) { notify.error("That page address is reserved or already in use."); return; }
    const id = `page-${crypto.randomUUID().slice(0, 8)}`;
    update((draft) => { draft.pages.push({ id, slug, title: title.trim(), navLabel: title.trim(), visibleInNavigation: true, publiclyAccessible: true, sections: [{ id: "content", title: title.trim(), body: "", visible: true }] }); draft.navigation.push({ id: `nav-${id}`, label: title.trim(), destinationType: "page", pageId: id, visible: true, order: draft.navigation.length }); });
    setPreviewNavigatedPath(undefined); setSelectedPageId(id); setSelected(""); setToolPage("pages"); setMobileMode("edit");
    return id;
  };
  const removePage = (pageId: string) => {
    const page = content?.pages.find((entry) => entry.id === pageId);
    if (!page || page.id === "home" || !window.confirm(`Delete the custom page “${page.title}”? This removes its draft content and navigation item.`)) return;
    update((draft) => { draft.pages = draft.pages.filter((entry) => entry.id !== pageId); draft.navigation = draft.navigation.filter((item) => item.pageId !== pageId); });
    setPreviewNavigatedPath(undefined); setSelectedPageId("home"); setSelected(""); setToolPage("pages");
  };
  const selectPage = (pageId: string) => { closeDedicatedEditor(); setPreviewNavigatedPath(undefined); setSelectedPageId(pageId); setSelected(""); setToolPage("pages"); setMobileMode("edit"); };
  const selectHomeSection = (id: string) => { closeDedicatedEditor(); setPreviewNavigatedPath(undefined); setSelectedPageId("home"); setToolPage(undefined); setSelected(id); setMobileMode("edit"); setPreviewFocus((current) => ({ ids: id === "contact" ? [id, "contacts"] : [id], version: (current?.version ?? 0) + 1 })); };
  const selectHomePage = () => selectHomeSection("home");
  const selectMenu = () => selectHomeSection("menu");
  const selectPageSection = (pageId: string, sectionId: string) => { closeDedicatedEditor(); setPreviewNavigatedPath(undefined); setSelectedPageId(pageId); setToolPage("pages"); setSelected(sectionId); setMobileMode("edit"); };
  const setSectionVisibility = (section: Section, visible: boolean) => update((draft) => {
    if (section.type === "home") visible = true;
    const entry = draft.presentation.sections.find((candidate) => candidate.id === section.id);
    if (entry) entry.visible = visible;
    const legacyField = baseFields[section.type as keyof typeof baseFields];
    if (legacyField) draft.presentation.visibleSections[legacyField as keyof typeof draft.presentation.visibleSections] = visible;
  });
  const addHomeSection = (type: SectionType) => {
    if (type !== "custom" && content?.presentation.sections.some((section) => section.type === type)) {
      setNotice(`${sectionOptionsTitle(type)} is already on Home.`);
      return;
    }
    const orphan = type === "custom" ? content?.customSections?.find((item) => !content.presentation.sections.some((entry) => entry.id === item.id)) : undefined;
    const newId = type === "custom" ? orphan?.id ?? `section-${crypto.randomUUID().slice(0, 8)}` : type;
    update((draft) => { Object.assign(draft, addBuilderSection(draft, type, newId)); });
    selectHomeSection(newId);
  };
  const addPageSection = (pageId: string) => {
    const id = `section-${crypto.randomUUID().slice(0, 8)}`;
    update((draft) => { const added = addPageContentSection(draft, pageId, id); if (added) Object.assign(draft, added); });
    selectPageSection(pageId, id);
  };

  const uploadOne = async (file: File, key: string) => {
    setUploadFeedback((items) => items.map((item) => item.key === key ? { ...item, status: "uploading", error: undefined } : item));
    try {
      const asset = await uploadWebsiteMedia(websiteId, file);
      setMedia((current) => current.some((item) => item.id === asset.id) ? current.map((item) => item.id === asset.id ? asset : item) : [asset, ...current]);
      setUploadFeedback((items) => items.map((item) => item.key === key ? { ...item, status: "uploaded", error: undefined } : item));
      setNotice(`${file.name} is ready in this website's image library.`);
    } catch (cause) {
      const limit = freeDraftLimitMessage(cause);
      const message = limit ?? (cause instanceof Error ? cause.message : "Image could not be uploaded.");
      setUploadFeedback((items) => items.map((item) => item.key === key ? { ...item, status: "failed", error: message, upgrade: Boolean(limit) } : item));
    }
  };
  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    setUploading(true);
    const batch = files.map((file) => ({ key: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`, file, status: "uploading" as const }));
    setUploadFeedback((items) => [...batch, ...items].slice(0, 20));
    for (const item of batch) await uploadOne(item.file, item.key);
    setUploading(false);
    try { const latest = await fetchWebsiteMedia(websiteId); setMedia((current) => { const combined = new Map([...latest, ...current].map((asset) => [asset.id, asset])); return [...combined.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }); }
    catch { /* The returned upload asset already appears immediately; next library load will retry the list request. */ }
  };
  const upload = (event: ChangeEvent<HTMLInputElement>) => { const files = [...(event.currentTarget.files ?? [])]; event.currentTarget.value = ""; void uploadFiles(files); };
  const retryUpload = async (item: UploadFeedback) => { setUploading(true); await uploadOne(item.file, item.key); setUploading(false); };
  const imagePicker = (url: string | undefined, alt: string | undefined, onChoose: (asset: WebsiteMediaAsset, altText: string) => void, onClear?: () => void) => <ImagePicker assets={media} websiteId={websiteId} currentUrl={url} currentAlt={alt} onChoose={onChoose} onClear={onClear} uploadControl={uploadedPicker} />;

  const save = async () => {
    if (!record || !content || !canEdit || (!customerRoute && membershipRole === "editor" && expirationChanged) || saving || publishing) return;
    setSaving(true); setError(""); setNotice("");
    const submitted = clone(content);
    const expiry = customerRoute || !expirationChanged ? record.expiresAt : localDateTimeToIso(expiresOn, expiresAtTime);
    if (expirationChanged && expiresOn && (!expiry || Date.parse(expiry) <= Date.now())) {
      setValidationIssues(["Expiration: choose a valid expiration time in the future."]);
      setSaving(false);
      return;
    }
      const checked = UpdateWebsiteEditorInputSchema.safeParse({ expectedRevision: record.revision, expiresAt: expiry, content: submitted, ...(selectedGeneratedTemplateId !== undefined ? { generatedTemplateId: selectedGeneratedTemplateId, catalogTemplateId: selectedGeneratedTemplateId ?? submitted.presentation.design } : {}) });
    if (!checked.success) { setValidationIssues(checked.error.issues.map((issue) => `${issue.path.join(" · ") || "Website"}: ${issue.message}`)); setSaving(false); return; }
    setValidationIssues([]);
    try {
      const saved = await updateWebsiteEditorContent(websiteId, checked.data);
      if (!isCafeEditorData(saved)) throw new Error(NOT_CAFE_CONTENT_MESSAGE);
      setRecord(saved);
      setSelectedGeneratedTemplateId(undefined);
      setContent((current) => current && JSON.stringify(current) === JSON.stringify(submitted) ? normalizeContent(saved.content) : current);
      const savedExpiryFields = splitLocalDateTime(saved.expiresAt);
      setExpiresOn((current) => current === expiresOn ? savedExpiryFields.date : current);
      setExpiresAtTime((current) => current === expiresAtTime ? savedExpiryFields.time : current);
      setNotice("Draft saved. Visitors still see the published version until you publish.");
      const [pubResult, mediaResult] = await Promise.allSettled([fetchWebsitePublication(websiteId), fetchWebsiteMedia(websiteId)]);
      if (pubResult.status === "fulfilled") setPublication(pubResult.value);
      else notify.warning(`Draft saved, but publication status could not be refreshed: ${pubResult.reason instanceof Error ? pubResult.reason.message : "Try reloading."}`);
      if (mediaResult.status === "fulfilled") setMedia(mediaResult.value);
      else if (pubResult.status === "fulfilled") notify.warning(`Draft saved, but image usage could not be refreshed: ${mediaResult.reason instanceof Error ? mediaResult.reason.message : "Try reloading."}`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.details?.length) {
        setValidationIssues(cause.details.map((detail) => `${detail.path.join(" · ") || "Website"}: ${detail.message}`));
        notify.error(`${cause.message} (request ${cause.requestId ?? "without an ID"})`, { id: "form-errors" });
      } else if (cause instanceof ApiError && cause.status === 409) setError(cause.message);
      else notify.failure(cause, "Draft could not be saved. Your edits are still in the editor.", { retry: () => void save() });
    }
    finally { setSaving(false); }
  };
  const openPublishDialog = () => {
    if (!canPublish || !record || !content || !publication || saving || publishing) return;
    if (dirty) {
      setPublishSaveWarning(true);
      setSaveButtonHighlighted(true);
      saveButtonRef.current?.focus({ preventScroll: true });
      if (saveHighlightTimeout.current) window.clearTimeout(saveHighlightTimeout.current);
      saveHighlightTimeout.current = window.setTimeout(() => setSaveButtonHighlighted(false), 2200);
      return;
    }
    setPublishError("");
    setPublishDialogOpen(true);
  };
  const publish = async () => {
    if (!canPublish || !record || !content || !publication || dirty || saving || publishing) return;
    await runSingleFlight(publishInFlight, async () => {
      const validated = CafeWebsiteEditorContentV3Schema.safeParse(record.content);
      if (!validated.success) {
        const message = "Save a valid version 3 draft before publishing.";
        setPublishError(message);
        notify.error(message);
        return;
      }
      setPublishing(true); setPublishError(""); setNotice("");
      try {
        const result = await publishWebsite(websiteId, record.revision);
        if ("approvalRequired" in result) {
          const message = "Your website was submitted for administrator approval. It will be visible to visitors after approval.";
          setPublishDialogOpen(false);
          setNotice(message);
          notify.success(message);
          try { setPublication(await fetchWebsitePublication(websiteId)); }
          catch { notify.warning("Your publication request was submitted, but its status could not be refreshed. Reload to check its status."); }
          return;
        }
        const message = `Website published successfully. Visitors can now see version ${result.versionNumber}.`;
        setPublication(result);
        setPreviewMode("published");
        setPublishDialogOpen(false);
        setNotice(message);
        notify.success(message);
      } catch (cause) {
        const message = failureMessage(cause, "Website could not be published. Please try again.");
        setPublishError(message);
        if (cause instanceof ApiError && cause.status === 409) setError(message);
        notify.failure(cause, "Website could not be published. Please try again.", { retry: () => void publish() });
      } finally {
        setPublishing(false);
      }
    });
  };

  if (loading || record?.id !== websiteId) return <p className="p-6" role="status">Loading website builder…</p>;
  if (!record || !content) return <section className="space-y-3 p-6" role="alert"><h1 className="text-2xl font-semibold">Builder unavailable</h1><p>{error || "This website does not have supported structured content."}</p><Link className="underline" to={customerRoute ? "/customer/dashboard" : `/admin/websites/${websiteId}/settings`}>{customerRoute ? "Return to dashboard" : "Open website settings"}</Link></section>;

  const grouped = content.presentation.sections;
  const updateContent = (change: (draft: CafeWebsiteContentV3) => void) => update(change);
  const uploadedPicker = <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"><ImagePlus size={16} />{uploading ? "Uploading images…" : "Upload JPEG, PNG or WebP images"}<input className="sr-only" type="file" accept={mediaAccept} multiple disabled={uploading} onChange={upload} /></label>;
  const uploadFeedbackView = uploadFeedback.length > 0 && <ul className="space-y-2" aria-live="polite">{uploadFeedback.map((item) => <li className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs" key={item.key}><span className={item.upgrade ? "min-w-0" : "min-w-0 truncate"}>{item.file.name} · {item.status === "uploading" ? "Uploading…" : item.status === "uploaded" ? "Uploaded" : item.error}{item.upgrade && <> <SeePlansLink/></>}</span>{item.status === "failed" && !item.upgrade && <button className="shrink-0 underline" disabled={uploading} onClick={() => void retryUpload(item)} type="button">Retry</button>}</li>)}</ul>;

  const generatedActiveColors = selectedGeneratedTemplateId === undefined ? record?.generatedDesignConfig?.palette : selectedGeneratedTemplateId ? generatedTemplates.find((entry) => entry.templateId === selectedGeneratedTemplateId)?.designConfig.palette : undefined;
  const paletteTemplateId = selectedGeneratedTemplateId === undefined
    ? (record?.catalogTemplateId === "cafe-legacy" ? content.presentation.design : record?.catalogTemplateId ?? content.presentation.design)
    : selectedGeneratedTemplateId ?? content.presentation.design;
  const originalPaletteColors = selectedGeneratedTemplateId ? generatedActiveColors ?? undefined : undefined;
  const originalColors = originalColorCombination(paletteTemplateId, originalPaletteColors);
  const originalSelected = !content.presentation.brandColors || (record?.catalogTemplateId === "ecommerce-brutalist"
    ? matchesOriginalColorCombination(paletteTemplateId, content.presentation.brandColors)
    : matchesOriginalColorCombination(paletteTemplateId, content.presentation.brandColors, originalPaletteColors));
  const activeBrandColors = content.presentation.brandColors ?? (record?.catalogTemplateId === "ecommerce-brutalist"
    ? { primary: "#F5E900", secondary: "#D1C700", background: "#FFFFFF", text: "#111111" }
    : generatedActiveColors ? { primary: generatedActiveColors.primary, secondary: generatedActiveColors.secondary, background: generatedActiveColors.background, text: generatedActiveColors.text }
      : { primary: originalColors.colors.primary ?? originalColors.colors.accent!, secondary: originalColors.colors.secondary ?? originalColors.colors.accent ?? originalColors.colors.primary!, background: originalColors.colors.background!, text: originalColors.colors.text! });
  const displayedBrandColors = originalSelected ? originalColors.colors : record?.catalogTemplateId !== "ecommerce-brutalist" && !previewGeneratedDesignConfig && content.presentation.mode === "dark"
    ? { primary: `color-mix(in srgb, ${activeBrandColors.primary} 72%, #111713)`, secondary: `color-mix(in srgb, ${activeBrandColors.secondary} 78%, white)`, background: `color-mix(in srgb, ${activeBrandColors.background} 12%, #101713)`, text: `color-mix(in srgb, ${activeBrandColors.text} 18%, white)` }
    : activeBrandColors;
  const openMenuItemEditor = (categoryId: string, item?: MenuItem) => {
    const next = item ? clone(item) : { id: crypto.randomUUID(), name: "", price: { amount: 0, currency: "ETB" }, featured: false } as MenuItem;
    setMenuCategoryEditor(undefined);
    setMenuItemEditor({ categoryId, item: next, isNew: !item });
  };
  const openMenuCategoryEditor = (category?: MenuCategory) => {
    setMenuItemEditor(undefined);
    setMenuCategoryEditor(category ? { categoryId: category.id, name: category.name, description: category.description ?? "" } : { name: "", description: "" });
  };
  const renderMenuCategoryEditor = () => {
    if (!menuCategoryEditor || !content?.menu) return null;
    const category = menuCategoryEditor.categoryId ? content.menu.categories.find((entry) => entry.id === menuCategoryEditor.categoryId) : undefined;
    const saveCategory = () => {
      if (!menuCategoryEditor.categoryId && !canAddCategory) {
        setValidationIssues(["Your menu category limit has been reached."]);
        return;
      }
      const id = menuCategoryEditor.categoryId ?? crypto.randomUUID();
      const candidate = { id, name: menuCategoryEditor.name, ...(menuCategoryEditor.description.trim() ? { description: menuCategoryEditor.description } : {}), items: category?.items ?? [] };
      const parsed = CafeMenuCategorySchema.safeParse(candidate);
      if (!parsed.success) {
        setValidationIssues(parsed.error.issues.map((issue) => `${issue.path.join(" · ") || "Category"}: ${issue.message}`));
        return;
      }
      setValidationIssues([]);
      updateContent((next) => {
        next.menu ??= { title: "Our menu", categories: [] };
        const index = next.menu.categories.findIndex((entry) => entry.id === id);
        if (index < 0) next.menu.categories.push(parsed.data);
        else next.menu.categories[index] = parsed.data;
      });
      setMenuCategoryEditor(undefined);
      setNotice(menuCategoryEditor.categoryId ? "Category saved to the draft." : "Category added to the draft.");
    };
    const updateDraft = (change: Partial<NonNullable<typeof menuCategoryEditor>>) => setMenuCategoryEditor((current) => current ? { ...current, ...change } : current);
    return <Panel title={category ? "Edit category" : "Add category"} description={`Menu / ${category ? category.name : "New category"}`}>
      <div className="mx-auto max-w-3xl space-y-6">
        <nav aria-label="Breadcrumb"><ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><li><button className="font-medium text-primary hover:underline" onClick={() => setMenuCategoryEditor(undefined)} type="button">Menu</button></li><li aria-hidden="true">/</li><li aria-current="page">{category ? "Edit category" : "Add category"}</li></ol></nav>
        <div className="rounded-xl border border-border bg-card p-5 shadow-raised sm:p-7"><h3 className="text-2xl font-semibold">{category ? "Edit category" : "Add category"}</h3><div className="mt-6 space-y-4"><Field label="Category name"><input autoFocus className={fieldClass} maxLength={100} value={menuCategoryEditor.name} onChange={(event) => updateDraft({ name: event.target.value })} /></Field><Field label="Description (optional)"><textarea className={fieldClass} maxLength={300} rows={4} value={menuCategoryEditor.description} onChange={(event) => updateDraft({ description: event.target.value })} /></Field></div><div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-5"><button className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={saveCategory} type="button">Save category</button><button className="min-h-10 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted" onClick={() => setMenuCategoryEditor(undefined)} type="button">Cancel</button></div></div>
      </div>
    </Panel>;
  };
  const renderMenuItemEditor = () => {
    if (!menuItemEditor || !content?.menu) return null;
    const category = content.menu.categories.find((entry) => entry.id === menuItemEditor.categoryId);
    if (!category) return null;
    const draft = menuItemEditor.item;
    const setDraft = (item: MenuItem) => setMenuItemEditor((current) => current ? { ...current, item } : current);
    const saveItem = () => {
      const parsed = CafeMenuItemSchema.safeParse(draft);
      if (!parsed.success) {
        setValidationIssues(parsed.error.issues.map((issue) => `${issue.path.join(" · ") || "Menu item"}: ${issue.message}`));
        return;
      }
      setValidationIssues([]);
      updateContent((next) => {
        next.menu ??= { title: "Our menu", categories: [] };
        const targetCategory = next.menu.categories.find((entry) => entry.id === menuItemEditor.categoryId);
        if (!targetCategory) return;
        const index = targetCategory.items.findIndex((entry) => entry.id === parsed.data.id);
        if (index < 0) targetCategory.items.push(parsed.data);
        else targetCategory.items[index] = parsed.data;
      });
      setMenuItemEditor(undefined);
      setNotice(menuItemEditor.isNew ? "Menu item added to the draft." : "Menu item saved to the draft.");
    };
    return <Panel title={menuItemEditor.isNew ? "Add menu item" : "Edit menu item"} description={`Menu / ${category.name} / ${menuItemEditor.isNew ? "Add item" : "Edit item"}`}>
      <div className="mx-auto max-w-3xl space-y-6"><nav aria-label="Breadcrumb"><ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><li><button className="font-medium text-primary hover:underline" onClick={() => setMenuItemEditor(undefined)} type="button">Menu</button></li><li aria-hidden="true">/</li><li>{category.name}</li><li aria-hidden="true">/</li><li aria-current="page">{menuItemEditor.isNew ? "Add item" : "Edit item"}</li></ol></nav>
        <button className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted" onClick={() => setMenuItemEditor(undefined)} type="button">Back to Menu</button>
        <div className="rounded-xl border border-border bg-card p-5 shadow-raised sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">{category.name}</p>
          <h3 className="mt-1 text-2xl font-semibold">{menuItemEditor.isNew ? "Add menu item" : "Edit menu item"}</h3>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Field label="Item name"><input autoFocus className={fieldClass} maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
            <Field label="Price"><input className={fieldClass} type="number" min="0" max="1000000" step="any" value={Number.isNaN(draft.price.amount) ? "" : draft.price.amount} onChange={(event) => setDraft({ ...draft, price: { ...draft.price, amount: event.target.value === "" ? Number.NaN : Number(event.target.value) } })} /></Field>
            <Field label="Currency"><select className={fieldClass} value={draft.price.currency} onChange={(event) => setDraft({ ...draft, price: { ...draft.price, currency: event.target.value } })}>{["ETB", "USD", "EUR", "GBP", "KES", "AED"].map((currency) => <option key={currency}>{currency}</option>)}</select></Field>
            <Field label="Description (optional)"><textarea className={fieldClass} maxLength={500} rows={3} value={draft.description ?? ""} onChange={(event) => setDraft({ ...draft, description: event.target.value || undefined })} /></Field>
          </div>
          <section className="mt-6 space-y-3 border-t border-border pt-5"><h4 className="font-semibold">Image</h4>{imagePicker(draft.imageUrl, draft.imageAlt, (asset, alt) => setDraft({ ...draft, imageUrl: asset.imageUrl, imageAlt: alt }), () => setDraft({ ...draft, imageUrl: undefined, imageAlt: undefined }))}</section>
          <label className="mt-5 flex min-h-10 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={draft.featured} onChange={(event) => setDraft({ ...draft, featured: event.target.checked })} />Feature this item</label>
          <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-5"><button className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={saveItem} type="button">Save item</button><button className="min-h-10 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted" onClick={() => setMenuItemEditor(undefined)} type="button">Cancel</button></div>
        </div>
      </div>
    </Panel>;
  };
  const renderTemplateSection = () => {
    const commerceSettings = content.productCatalog.commerce ?? { fulfillment: "both" as const };
    if (record?.catalogTemplateId === "ecommerce-brutalist") return <section aria-label="Website template" className="space-y-5 rounded-xl border border-border p-4 sm:p-5"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">E-commerce</p><h3 className="mt-1 text-lg font-semibold">Neo-brutalist storefront</h3><p className="mt-1 text-sm text-muted-foreground">This category has one storefront design. Store options are saved in your draft and take effect after you publish.</p></div><div className="grid gap-4 sm:grid-cols-2"><Field label="Fulfillment options"><select className={fieldClass} value={commerceSettings.fulfillment} onChange={(event) => updateContent((draft) => { draft.productCatalog.commerce ??= { fulfillment: "both" }; draft.productCatalog.commerce.fulfillment = event.target.value as typeof draft.productCatalog.commerce.fulfillment; })}><option value="delivery">Delivery</option><option value="pickup">Store pickup</option><option value="both">Delivery and pickup</option></select></Field><Field label="Delivery fee (ETB, optional)" hint="Leave blank if you confirm delivery fees with each customer."><input className={fieldClass} inputMode="decimal" max="9999999999.99" min="0" step="0.01" type="number" value={commerceSettings.deliveryFee ?? ""} onChange={(event) => updateContent((draft) => { draft.productCatalog.commerce ??= { fulfillment: "both" }; if (event.target.value) draft.productCatalog.commerce.deliveryFee = event.target.value; else delete draft.productCatalog.commerce.deliveryFee; })} /></Field></div><Field label="Manual bank or mobile money transfer instructions (optional)" hint="These instructions are shown to shoppers who choose manual transfer. Payment is not verified automatically."><textarea className={fieldClass} maxLength={1200} rows={4} value={commerceSettings.manualTransferInstructions ?? ""} onChange={(event) => updateContent((draft) => { draft.productCatalog.commerce ??= { fulfillment: "both" }; if (event.target.value.trim()) draft.productCatalog.commerce.manualTransferInstructions = event.target.value; else delete draft.productCatalog.commerce.manualTransferInstructions; })} /></Field><p className="text-xs text-muted-foreground">Order currency is ETB. Product prices and delivery settings must be published before they are used at checkout.</p></section>;
    const Renderer = getTemplate("cafe", "3")?.renderer;
    const preview = (design: typeof designs[number]["id"]) => ({ ...content, presentation: { ...content.presentation, design } });
    const publiclyAvailableTemplateIds = new Set(templateVisibility.map((entry) => entry.templateId));
    const visibleDesigns = designs.filter((design) => publiclyAvailableTemplateIds.has(design.id));
    return <section aria-label="Website template" className="space-y-4 rounded-xl border border-border p-4 sm:p-5"><div><h3 className="text-lg font-semibold">Website Template</h3><p className="mt-1 text-sm text-muted-foreground">Choose the structure and visual direction for your site. Your content, media, menu, and settings stay in the draft.</p></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{visibleDesigns.map((design) => { const selected = !selectedGeneratedTemplateId && content.presentation.design === design.id; return <article className={cx("overflow-hidden rounded-xl border bg-card", selected ? "border-primary ring-2 ring-primary/20" : "border-border")} key={design.id}><div className="relative h-36 overflow-hidden bg-muted"><div className="pointer-events-none absolute left-1/2 top-0 w-[1200px] origin-top" style={{ transform: "translateX(-50%) scale(.2)" }}><BuiltInCafeRendererAdapter content={preview(design.id)} routePath={`/site/${content.slug}`} mediaBasePath={`/api/v1/websites/${encodeURIComponent(websiteId)}/media`} viewportWidth={1200} fetchRatings={false}/></div></div><div className="p-3"><div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold">{design.name}</h4><p className="mt-1 text-xs leading-5 text-muted-foreground">{design.detail}</p></div>{selected && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-primary">Current</span>}</div><button className="mt-3 min-h-9 rounded-lg border px-3 text-sm font-semibold hover:bg-muted" aria-pressed={selected} onClick={() => { setSelectedGeneratedTemplateId(null); updateContent((draft) => { draft.presentation.design = design.id; }); }} type="button">{selected ? "Selected" : "Apply template"}</button></div></article>; })}{generatedTemplates.map((generated) => { const selected = selectedGeneratedTemplateId === generated.templateId; return <article className={cx("overflow-hidden rounded-xl border bg-card", selected ? "border-primary ring-2 ring-primary/20" : "border-border")} data-generated-template-id={generated.templateId} key={generated.templateId}><div className="relative h-36 overflow-hidden bg-muted"><div className="pointer-events-none absolute left-1/2 top-0 w-[1200px] origin-top" style={{ transform: "translateX(-50%) scale(.2)" }}>{Renderer && <Renderer content={content} generatedDesignConfig={generated.designConfig} routePath={`/site/${content.slug}`} mediaBasePath={`/api/v1/websites/${encodeURIComponent(websiteId)}/media`} viewportWidth={1200} fetchRatings={false}/>}</div></div><div className="p-3"><div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold">{generated.displayName}</h4><p className="mt-1 text-xs leading-5 text-muted-foreground">{generated.description}</p></div>{selected && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-primary">Current</span>}</div><button className="mt-3 min-h-9 rounded-lg border px-3 text-sm font-semibold hover:bg-muted" aria-pressed={selected} onClick={() => setSelectedGeneratedTemplateId(generated.templateId)} type="button">{selected ? "Selected" : "Apply template"}</button></div></article>; })}</div>{generatedTemplatesLoading && <p className="text-sm text-muted-foreground" role="status">Loading available admin templates…</p>}{(generatedTemplatesError || templateVisibilityError) && <p className="text-sm text-destructive" role="alert">{generatedTemplatesError || templateVisibilityError}</p>}{!generatedTemplatesLoading && !generatedTemplatesError && generatedTemplates.length === 0 && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No additional admin-managed templates are currently available.</p>}</section>;
  };
  const renderSectionEditor = () => {
    if (menuCategoryEditor) return renderMenuCategoryEditor();
    if (menuItemEditor) return renderMenuItemEditor();
    if (toolPage === "pages") return <Panel title={selectedPage?.title ?? "Page"} description={selectedPage?.id === "home" ? "Edit the Home page and its navigation settings. Choose a section in Content to edit its content." : "Edit this page and its sections. Choose a section in Content to focus its content fields."}><PageEditorPanel content={content} selectedId={selectedPageId} focusedSectionId={selectedPageId === "home" ? undefined : selected || undefined} onChange={update} onDelete={removePage} onSectionRemoved={(id) => { if (selected === id) setSelected(""); }} />{selectedPage && <section className="mt-6 max-w-2xl space-y-4 border-t pt-5"><div><h3 className="font-semibold">Search and sharing details</h3><p className="text-sm text-muted-foreground">These optional values apply to this page after you publish. Blank fields use the website defaults.</p></div><Field label="Search title"><input className={fieldClass} maxLength={120} value={selectedPage.seo?.title ?? ""} placeholder={selectedPage.title} onChange={(event) => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (!page) return; page.seo ??= {}; if (event.target.value) page.seo.title = event.target.value; else delete page.seo.title; if (!Object.keys(page.seo).length) delete page.seo; })} /></Field><Field label="Search description"><textarea className={fieldClass} rows={3} maxLength={320} value={selectedPage.seo?.description ?? ""} placeholder={content.seo.description} onChange={(event) => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (!page) return; page.seo ??= {}; if (event.target.value) page.seo.description = event.target.value; else delete page.seo.description; if (!Object.keys(page.seo).length) delete page.seo; })} /></Field><Field label="Social title (optional)"><input className={fieldClass} maxLength={120} value={selectedPage.seo?.socialTitle ?? ""} placeholder={selectedPage.seo?.title || selectedPage.title} onChange={(event) => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (!page) return; page.seo ??= {}; if (event.target.value) page.seo.socialTitle = event.target.value; else delete page.seo.socialTitle; if (!Object.keys(page.seo).length) delete page.seo; })} /></Field><Field label="Social description (optional)"><textarea className={fieldClass} rows={3} maxLength={320} value={selectedPage.seo?.socialDescription ?? ""} placeholder={selectedPage.seo?.description || content.seo.description} onChange={(event) => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (!page) return; page.seo ??= {}; if (event.target.value) page.seo.socialDescription = event.target.value; else delete page.seo.socialDescription; if (!Object.keys(page.seo).length) delete page.seo; })} /></Field><Field label="Canonical URL (optional)" hint="Must be a public URL on this website. Other destinations are ignored in published metadata."><input className={fieldClass} type="url" maxLength={2048} placeholder="https://your-site.example/site/your-business/page" value={selectedPage.seo?.canonicalUrl ?? ""} onChange={(event) => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (!page) return; page.seo ??= {}; if (event.target.value) page.seo.canonicalUrl = event.target.value; else delete page.seo.canonicalUrl; if (!Object.keys(page.seo).length) delete page.seo; })} /></Field><div className="space-y-2"><p className="text-sm font-medium">Social image (optional)</p>{imagePicker(selectedPage.seo?.openGraphImageUrl, undefined, (asset) => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (page) { page.seo ??= {}; page.seo.openGraphImageUrl = asset.imageUrl; } }), () => updateContent((draft) => { const page = draft.pages.find((entry) => entry.id === selectedPageId); if (page?.seo) { delete page.seo.openGraphImageUrl; if (!Object.keys(page.seo).length) delete page.seo; } }))}</div></section>}</Panel>;
    if ((toolPage === "appearance" || toolPage === "templates") && !advancedDesignAvailable) return <Panel title="Design" description="Advanced design customization is unavailable on this plan."><p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Your current design and content are preserved. Contact support to learn about plan options.</p></Panel>;
    const renderHomepageSections = () => { const homeSections = content.presentation.sections.filter((section) => ["about", "gallery", "contact"].includes(section.type)); return <><section aria-labelledby="homepage-sections-title"><div className="mb-3"><h3 id="homepage-sections-title" className="text-base font-semibold">Homepage Sections</h3><p className="mt-1 text-sm text-muted-foreground">Choose which sections appear on your homepage. Your Hero section is always visible.</p></div><div className="space-y-2">{[{ id: "hero", title: "Hero", description: "Your first impression and primary welcome message.", required: true, featured: false, enabled: true, section: undefined }, { id: "featured-menu-items", title: "Featured Menu", description: "Highlighted drinks and dishes selected from your Menu.", required: false, enabled: content.featuredMenu.enabled, featured: true, section: undefined }, ...homeSections.map((section) => ({ id: section.id, title: section.navLabel, description: section.type === "about" ? "Your story, caf? background, and origin details." : section.type === "gallery" ? "A visual collection of your caf? and coffee." : "Your address, opening hours, map, and social links.", required: false, featured: false, enabled: section.visible, section }))].map((item) => <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 sm:p-4" key={item.id}><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="font-semibold">{item.title}</h4>{item.required && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Required</span>}</div><p className="mt-1 text-sm text-muted-foreground">{item.description}</p></div><button type="button" role="switch" aria-checked={item.enabled} disabled={item.required} onClick={() => { if (item.featured) updateContent((draft) => { draft.featuredMenu.enabled = !draft.featuredMenu.enabled; }); else if (item.section) setSectionVisibility(item.section, !item.enabled); }} className={cx("inline-flex min-h-10 min-w-20 items-center justify-center rounded-full border px-3 text-xs font-semibold", item.enabled ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-muted text-muted-foreground", item.required && "cursor-not-allowed opacity-80")}>{item.enabled ? "ON" : "OFF"}</button></div>)}</div></section></>; };
    if (selected === "home-page") { return <Panel title="Home" description="Edit the sections visitors see on your homepage. Choose a section from Home to begin editing its content."><section aria-label="Homepage content" className="grid gap-3 sm:grid-cols-2">{[{ id: "home", title: "Hero", description: "Your first impression." }, { id: "featured-menu-items", title: "Featured Menu Items", description: "Highlight selected Menu items." }, { id: "about", title: "About", description: "Tell your story." }, { id: "gallery", title: "Gallery", description: "Showcase caf? photographs." }, { id: "contact", title: "Contact", description: "Help guests reach you." }].map((item) => <button className="rounded-xl border p-4 text-left hover:border-primary" key={item.id} onClick={() => selectHomeSection(item.id)} type="button"><span className="font-semibold">{item.title}</span><span className="mt-1 block text-sm text-muted-foreground">{item.description}</span></button>)}</section></Panel>; }
    if (selectedSection?.type === "home") return <Panel title="Hero Section" description="This is the first impression visitors see when opening your website. Keep the headline clear and welcoming.">
      <div className="space-y-6">
        <section className="space-y-4"><div><h3 className="font-semibold">Business information</h3><p className="text-sm text-muted-foreground">Your business name and description are used across the website.</p></div><Field label="Business name"><input className={fieldClass} maxLength={200} value={content.businessName} onChange={(event) => updateContent((draft) => { draft.businessName = event.target.value; })} /></Field></section>
        <section className="space-y-4 border-t pt-5"><div><h3 className="font-semibold">Hero message</h3><p className="text-sm text-muted-foreground">This is the first heading and supporting text visitors see.</p></div><Field label="Main heading"><input className={fieldClass} maxLength={200} value={content.hero.title} onChange={(event) => updateContent((draft) => { draft.hero.title = event.target.value; })} /></Field><Field label="Supporting text"><textarea className={fieldClass} rows={3} maxLength={1000} value={content.hero.description} onChange={(event) => updateContent((draft) => { draft.hero.description = event.target.value; })} /></Field></section>
        <section className="space-y-3 border-t pt-5"><div><h3 className="font-semibold">Hero image</h3><p className="text-sm text-muted-foreground">Recommended landscape photo. Replace or remove the current image below.</p></div>{imagePicker(content.hero.imageUrl, content.hero.imageAlt, (asset, alt) => updateContent((draft) => { draft.hero.imageUrl = asset.imageUrl; draft.hero.imageAlt = alt; }), () => updateContent((draft) => { delete draft.hero.imageUrl; delete draft.hero.imageAlt; }))}</section>
        <details open className="rounded-xl border p-4"><summary className="cursor-pointer font-medium">Optional hero details</summary><div className="mt-4 space-y-4"><Field label="Supporting note"><input className={fieldClass} maxLength={240} value={content.hero.supportingNote ?? ""} placeholder="e.g. Freshly roasted daily" onChange={(event) => updateContent((draft) => { if (event.target.value) draft.hero.supportingNote = event.target.value; else delete draft.hero.supportingNote; })} /></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Primary button text"><input className={fieldClass} maxLength={80} value={content.hero.primaryActionLabel ?? ""} placeholder="Explore the Menu" onChange={(event) => updateContent((draft) => { if (event.target.value) draft.hero.primaryActionLabel = event.target.value; else delete draft.hero.primaryActionLabel; })} /></Field><Field label="Secondary button text (optional)"><input className={fieldClass} maxLength={80} value={content.hero.secondaryActionLabel ?? ""} placeholder="Visit Our Café" onChange={(event) => updateContent((draft) => { if (event.target.value) draft.hero.secondaryActionLabel = event.target.value; else delete draft.hero.secondaryActionLabel; })} /></Field></div></div></details>
      </div>
    </Panel>;

    if (selected === "featured-menu-items") {
      const menuItems = content.menu?.categories.flatMap((category) => category.items.map((item) => ({ category, item }))) ?? [];
      const featuredCount = menuItems.filter(({ item }) => item.featured).length;
      return <Panel title="Featured Menu Items" description="Highlight signature drinks and dishes on your homepage."><div className="space-y-5">
        <button className="min-h-10 rounded-lg border px-3 text-sm font-medium hover:bg-muted" onClick={selectMenu} type="button">Open Menu Editor</button>
        <section className="rounded-xl border border-border bg-muted/20 p-4" aria-labelledby="featured-home-setting"><div className="flex flex-wrap items-center justify-between gap-4"><div><h3 id="featured-home-setting" className="text-base font-semibold">Show Featured Menu on homepage</h3><p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">Choose whether the featured items selected below appear on the Home page.</p></div><button type="button" role="switch" aria-checked={content.featuredMenu.enabled} onClick={() => updateContent((draft) => { draft.featuredMenu.enabled = !draft.featuredMenu.enabled; })} className={cx("inline-flex min-h-10 min-w-24 items-center justify-center rounded-full border px-3 text-xs font-semibold", content.featuredMenu.enabled ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-muted text-muted-foreground")}>{content.featuredMenu.enabled ? "ON" : "OFF"}</button></div></section>
        <Field label="Section heading"><input className={fieldClass} maxLength={120} value={content.featuredMenu.title} onChange={(event) => updateContent((draft) => { draft.featuredMenu.title = event.target.value; })} /></Field>
        <Field label="Introduction (optional)"><textarea className={fieldClass} rows={2} maxLength={500} value={content.featuredMenu.intro ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.featuredMenu.intro = event.target.value; else delete draft.featuredMenu.intro; })} /></Field>
        <section><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Select items from your Menu</h3><p className="mt-1 text-sm text-muted-foreground">Turn Featured ON for the items you want to highlight.</p></div><span className="rounded-full bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary">{featuredCount} of {menuItems.length} featured</span></div>{menuItems.length ? <div className="grid gap-3">{menuItems.map(({ category, item }) => <FeaturedMenuItemRow key={`${category.id}:${item.id}`} websiteId={websiteId} category={category} item={item} onToggle={() => updateContent((draft) => { const match = draft.menu?.categories.find((entry) => entry.id === category.id)?.items.find((entry) => entry.id === item.id); if (match) match.featured = !match.featured; })} />)}</div> : <div className="rounded-xl border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Your Menu has no items yet.</p><button className="mt-3 min-h-10 rounded-lg border px-3 text-sm font-medium" onClick={selectMenu} type="button">Open Menu Editor</button></div>}</section>{!content.featuredMenu.enabled && <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">Featured Menu is hidden from the homepage.</p>}
      </div></Panel>;
    }
    if (selectedSection?.type === "menu" && content.menu) return <Panel title="Menu" description="Organize your drinks and dishes into categories. Every menu item also gets its own detail page on your website.">{uploadFeedbackView}<MenuEditorPanel menu={content.menu} websiteId={websiteId} media={media} uploading={uploading} itemUsage={menuItemUsage} itemLimit={itemLimit} categoryUsage={menuCategoryUsage} categoryLimit={categoryLimit} onUpload={uploadFiles} onEditItem={openMenuItemEditor} onAddItem={(categoryId) => openMenuItemEditor(categoryId)} onEditCategory={openMenuCategoryEditor} onAddCategory={() => openMenuCategoryEditor()} onChange={updateContent} /></Panel>;

    if (selectedSection?.type === "about" && content.about) return <Panel title="About" description="Tell visitors who you are, how you source and roast your coffee, and what makes your kitchen feel like home."><div className="max-w-4xl space-y-6"><div className="rounded-xl border border-primary/20 bg-primary/5 p-4 sm:p-5"><p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">About page</p><h3 className="mt-1 text-lg font-semibold">Tell your caf? story</h3><p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">This content introduces visitors to your people, your coffee, and the feeling you want guests to take with them.</p></div><section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="mb-4"><h3 className="text-base font-semibold">Your story</h3><p className="mt-1 text-sm text-muted-foreground">Add the heading, main story, and supporting paragraph that appear in your About section.</p></div><div className="space-y-4"><Field label="Section heading"><input className={fieldClass} maxLength={120} placeholder="Our story" value={content.about.title} onChange={(event) => updateContent((draft) => { draft.about!.title = event.target.value; })} /></Field><Field label="Business story" hint="Share how your caf? began, how you source coffee, or what makes the space feel like home."><textarea className={cx(fieldClass, "min-h-44 resize-y")} rows={7} maxLength={5000} placeholder="Tell visitors the story behind your caf??" value={content.about.story} onChange={(event) => updateContent((draft) => { draft.about!.story = event.target.value; })} /></Field><Field label="Supporting description" hint="A short supporting paragraph that sits beneath your story."><textarea className={cx(fieldClass, "min-h-24 resize-y")} rows={3} maxLength={1000} placeholder="Made with care, shared with the neighborhood." value={content.about.supportingDescription ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.about!.supportingDescription = event.target.value; else delete draft.about!.supportingDescription; })} /></Field></div></section><section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="mb-4"><h3 className="text-base font-semibold">Story photograph</h3><p className="mt-1 text-sm text-muted-foreground">Choose a photograph that helps visitors picture your caf?. Add a useful description for accessibility.</p></div>{imagePicker(content.about.imageUrl, content.about.imageAlt, (asset, alt) => updateContent((draft) => { draft.about!.imageUrl = asset.imageUrl; draft.about!.imageAlt = alt; }), () => updateContent((draft) => { delete draft.about!.imageUrl; delete draft.about!.imageAlt; }))}</section><section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="about-details-title"><div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h3 id="about-details-title" className="text-base font-semibold">Additional story details</h3><p className="mt-1 text-sm text-muted-foreground">Add founding year or coffee origin highlights.</p></div><span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">Optional</span></div><div className="space-y-3">{(content.about.details ?? []).map((detail, index) => <div className="flex items-start gap-2" key={index}><input aria-label={`About detail ${index + 1}`} className={fieldClass} maxLength={200} placeholder="For example, roasting since 2018" value={detail} onChange={(event) => updateContent((draft) => { draft.about!.details![index] = event.target.value; })} /><button className="mt-2 shrink-0 text-xs text-destructive underline" onClick={() => updateContent((draft) => { draft.about!.details!.splice(index, 1); if (!draft.about!.details!.length) delete draft.about!.details; })} type="button">Remove</button></div>)}<button className="min-h-10 rounded-lg border border-dashed px-3 text-sm font-medium hover:bg-muted disabled:opacity-40" disabled={(content.about.details?.length ?? 0) >= 8} onClick={() => updateContent((draft) => { draft.about!.details ??= []; draft.about!.details.push(""); })} type="button"><Plus className="mr-1.5 inline" size={15} />Add detail</button></div></section></div></Panel>;
    if (selectedSection?.type === "gallery" && content.gallery) return <Panel title="Gallery" description="Choose uploaded images for your gallery, then edit their descriptions and order."><details open className="rounded-xl border border-border bg-card"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:p-5"><span>Gallery content</span><span aria-hidden="true" className="text-lg text-muted-foreground">?</span></summary><div className="border-t border-border p-4 sm:p-5"><div className="space-y-5"><Field label="Section heading"><input className={fieldClass} maxLength={120} value={content.gallery.title} onChange={(event) => updateContent((draft) => { draft.gallery!.title = event.target.value; })} /></Field><Field label="Introduction (optional)"><textarea className={fieldClass} rows={2} maxLength={500} value={content.gallery.intro ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.gallery!.intro = event.target.value; else delete draft.gallery!.intro; })} /></Field><div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4"><div><h3 className="text-sm font-semibold">Upload images</h3><p className="text-xs text-muted-foreground">JPEG, PNG or WebP files. Uploaded images are added to your image library.</p></div>{uploadedPicker}</div>{uploadFeedbackView}<GalleryEditorPanel gallery={content.gallery} websiteId={websiteId} media={media} imageLimit={galleryLimit} onAdd={(asset) => updateContent((draft) => { if (!draft.gallery!.images.some((image) => image.id === asset.id)) draft.gallery!.images.push({ id: asset.id, imageUrl: asset.imageUrl, alt: asset.originalFilename ?? "Describe this image" }); })} onChange={updateContent} /></div></div></details></Panel>;
    if (selectedSection?.type === "contact" && content.contact) return <Panel title="Contact & Hours" description="Help guests find your café, call ahead, or check today's opening hours."><div className="space-y-4"><Field label="Section heading"><input className={fieldClass} maxLength={120} value={content.presentation.sections.find((section) => section.type === "contact")?.title ?? "Contact"} onChange={(event) => updateContent((draft) => { const section = draft.presentation.sections.find((entry) => entry.type === "contact"); if (section) section.title = event.target.value; })} /></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Phone"><input className={fieldClass} type="tel" value={content.contact.phone ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.contact!.phone = event.target.value; else delete draft.contact!.phone; })} /></Field><Field label="Email"><input className={fieldClass} type="email" value={content.contact.email ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.contact!.email = event.target.value; else delete draft.contact!.email; })} /></Field></div><div className="grid gap-4 sm:grid-cols-2">{(["street", "locality", "region", "country"] as const).map((key) => <Field key={key} label={({ street: "Street address", locality: "City or locality", region: "Region", country: "Country" })[key]}><input className={fieldClass} value={content.contact!.address?.[key] ?? ""} onChange={(event) => updateContent((draft) => { draft.contact!.address ??= {}; if (event.target.value) draft.contact!.address[key] = event.target.value; else delete draft.contact!.address[key]; if (!Object.values(draft.contact!.address).some(Boolean)) delete draft.contact!.address; })} /></Field>)}</div><section className="space-y-3 rounded-xl border border-border p-4"><label className="flex min-h-10 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={Boolean(content.contact.mapEnabled)} onChange={(event) => updateContent((draft) => { draft.contact!.mapEnabled = event.target.checked; })} />Show an interactive map on the public website</label>{content.contact.mapEnabled && <MapLocationPicker value={content.contact.mapCoordinates} onChange={(location) => updateContent((draft) => { if (location) { draft.contact!.mapCoordinates = { latitude: location.latitude, longitude: location.longitude }; if (location.address) draft.contact!.mapAddress = location.address; } else { delete draft.contact!.mapCoordinates; delete draft.contact!.mapAddress; } })} />}</section><Field label="Directions link (optional)"><input className={fieldClass} type="url" value={content.contact.mapUrl ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.contact!.mapUrl = event.target.value; else delete draft.contact!.mapUrl; })} /></Field><details open className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Social links ({(content.contact.socialLinks ?? []).length})</summary><div className="mt-3 space-y-3"><div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">Configured: {(content.contact.socialLinks ?? []).filter((link) => link.url).map((link) => link.label).join(", ") || "none"}. Choose a platform, then enter its real profile link.</p><div className="flex flex-wrap gap-2">{["Instagram", "Facebook", "WhatsApp"].filter((platform) => !(content.contact!.socialLinks ?? []).some((link) => link.label.toLowerCase() === platform.toLowerCase())).map((platform) => <button key={platform} className="rounded border px-3 py-2 text-xs" onClick={() => updateContent((draft) => { draft.contact!.socialLinks ??= []; draft.contact!.socialLinks.push({ label: platform, url: "" }); })} type="button">Add {platform}</button>)}</div></div>{(content.contact.socialLinks ?? []).map((social, index) => <div className="grid gap-2 sm:grid-cols-[.65fr_1.35fr_auto]" key={`${index}-${social.label}`}><Field label="Name"><input className={fieldClass} value={social.label} onChange={(event) => updateContent((draft) => { draft.contact!.socialLinks![index]!.label = event.target.value; })} /></Field><Field label="URL"><input className={fieldClass} type="url" value={social.url} onChange={(event) => updateContent((draft) => { draft.contact!.socialLinks![index]!.url = event.target.value; })} /></Field><button className="self-end px-2 py-3 text-xs text-destructive underline" onClick={() => updateContent((draft) => { draft.contact!.socialLinks!.splice(index, 1); })} type="button">Remove</button></div>)}</div></details><details open className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Opening hours ({(content.contact.openingHours ?? []).filter((hours) => !hours.closed).length} days open)</summary><div className="mt-3 space-y-2">{(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const).map((day) => { const row = content.contact!.openingHours?.find((hours) => hours.day === day); const closed = !row || row.closed; return <div className="grid items-center gap-2 sm:grid-cols-[.6fr_1fr_1fr_auto]" key={day}><span className="text-sm capitalize">{day}</span><Field label={`${day} opens`}><input className={fieldClass} type="time" disabled={closed} value={row?.opensAt ?? "09:00"} onChange={(event) => updateContent((draft) => { const entries = draft.contact!.openingHours ??= []; const target = entries.find((hours) => hours.day === day); if (target) target.opensAt = event.target.value; else entries.push({ day, closed: false, opensAt: event.target.value, closesAt: "17:00" }); })} /></Field><Field label={`${day} closes`}><input className={fieldClass} type="time" disabled={closed} value={row?.closesAt ?? "17:00"} onChange={(event) => updateContent((draft) => { const entries = draft.contact!.openingHours ??= []; const target = entries.find((hours) => hours.day === day); if (target) target.closesAt = event.target.value; else entries.push({ day, closed: false, opensAt: "09:00", closesAt: event.target.value }); })} /></Field><label className="flex min-h-10 items-center gap-2 text-xs"><input type="checkbox" checked={closed} onChange={(event) => updateContent((draft) => { const entries = draft.contact!.openingHours ??= []; const target = entries.find((hours) => hours.day === day); if (event.target.checked) { if (target) { target.closed = true; delete target.opensAt; delete target.closesAt; } else entries.push({ day, closed: true }); } else if (target) { target.closed = false; target.opensAt = "09:00"; target.closesAt = "17:00"; } else entries.push({ day, closed: false, opensAt: "09:00", closesAt: "17:00" }); })} />Closed</label></div>; })}</div></details></div></Panel>;

    if (selectedSection?.type === "faq" && content.faq) return <Panel title="FAQ" description="Answer common questions for visitors. Each question opens to show its answer."><FaqEditorPanel title={content.faq.title} questions={content.faq.questions} onChange={updateContent} /></Panel>;

    if (selectedSection?.type === "custom" && selectedCustom) return <Panel title={selectedCustom.title} description="Write a simple text section. Text is rendered safely as plain text on the public website."><div className="space-y-4"><Field label="Section title"><input className={fieldClass} maxLength={120} value={selectedCustom.title} onChange={(event) => updateContent((draft) => { const entry = draft.customSections!.find((item) => item.id === selected); if (entry) entry.title = event.target.value; const descriptor = draft.presentation.sections.find((item) => item.id === selected); if (descriptor) descriptor.title = event.target.value; })} /></Field><Field label="Navigation label"><input className={fieldClass} maxLength={50} value={selectedCustom.navLabel} onChange={(event) => updateContent((draft) => { const entry = draft.customSections!.find((item) => item.id === selected); if (entry) entry.navLabel = event.target.value; const descriptor = draft.presentation.sections.find((item) => item.id === selected); if (descriptor) descriptor.navLabel = event.target.value; })} /></Field><Field label="Section content"><textarea className={fieldClass} rows={8} maxLength={5000} value={selectedCustom.body} onChange={(event) => updateContent((draft) => { const entry = draft.customSections!.find((item) => item.id === selected); if (entry) entry.body = event.target.value; })} /></Field>{imagePicker(selectedCustom.imageUrl, selectedCustom.imageAlt, (asset, alt) => updateContent((draft) => { const entry = draft.customSections!.find((item) => item.id === selected); if (entry) { entry.imageUrl = asset.imageUrl; entry.imageAlt = alt; } }), () => updateContent((draft) => { const entry = draft.customSections!.find((item) => item.id === selected); if (entry) { delete entry.imageUrl; delete entry.imageAlt; } }))}</div></Panel>;

    if (toolPage === "templates") return <Panel title="Design" description="Choose a visual design for this website."><details className="rounded-xl border p-4"><summary className="cursor-pointer font-semibold">Website Template</summary><div className="mt-4">{renderTemplateSection()}</div></details><ColorCombinationsPanel currentName="Current website colors" currentColors={displayedBrandColors} selectionColors={activeBrandColors} original={originalColors} selectedCombinationId={originalSelected ? originalColors.id : undefined} alternatives={colorAlternatives(paletteTemplateId)} onSelect={(combo) => updateContent((draft) => { draft.presentation.brandColors = { primary: combo.colors.primary ?? combo.colors.accent ?? activeBrandColors.primary, secondary: combo.colors.secondary ?? combo.colors.accent ?? activeBrandColors.secondary, background: combo.colors.background ?? activeBrandColors.background, text: combo.colors.text ?? activeBrandColors.text }; })} /></Panel>;

    if (toolPage === "appearance") return <Panel title="Design" description="Shape your café's visual identity. Every selection updates the live draft preview immediately."><div className="space-y-7">
      <details className="rounded-xl border p-4"><summary className="cursor-pointer font-semibold">Website Template</summary><div className="mt-4">{renderTemplateSection()}</div></details>

      <ColorCombinationsPanel currentName="Current website colors" currentColors={displayedBrandColors} selectionColors={activeBrandColors} original={originalColors} selectedCombinationId={originalSelected ? originalColors.id : undefined} alternatives={colorAlternatives(paletteTemplateId)} onSelect={(combo) => updateContent((draft) => { draft.presentation.brandColors = { primary: combo.colors.primary ?? combo.colors.accent ?? activeBrandColors.primary, secondary: combo.colors.secondary ?? combo.colors.accent ?? activeBrandColors.secondary, background: combo.colors.background ?? activeBrandColors.background, text: combo.colors.text ?? activeBrandColors.text }; })} />


      <fieldset className="space-y-3"><legend className="text-sm font-semibold">Brand Colors</legend><p className="text-sm text-muted-foreground">Click any swatch to pick a custom color matching your signage or menu printouts.</p><div className="grid gap-3 sm:grid-cols-2"><BrandColorControl label="Primary color" description="Main buttons and active highlights." value={activeBrandColors.primary} onChange={(value) => updateContent((draft) => { draft.presentation.brandColors = { ...(draft.presentation.brandColors ?? activeBrandColors), primary: value }; })} /><BrandColorControl label="Secondary color" description="Subtle category labels and icons." value={activeBrandColors.secondary} onChange={(value) => updateContent((draft) => { draft.presentation.brandColors = { ...(draft.presentation.brandColors ?? activeBrandColors), secondary: value }; })} /><BrandColorControl label="Background color" description="Overall page surface canvas." value={activeBrandColors.background} onChange={(value) => updateContent((draft) => { draft.presentation.brandColors = { ...(draft.presentation.brandColors ?? activeBrandColors), background: value }; })} /><BrandColorControl label="Text color" description="Headings and body paragraphs." value={activeBrandColors.text} onChange={(value) => updateContent((draft) => { draft.presentation.brandColors = { ...(draft.presentation.brandColors ?? activeBrandColors), text: value }; })} /></div></fieldset>

      <fieldset><legend className="mb-3 text-sm font-semibold">Website Appearance</legend><div className="flex gap-2">{(["light", "dark"] as const).map((mode) => <button key={mode} aria-pressed={content.presentation.mode === mode} className={cx("min-h-11 flex-1 rounded-lg border px-4 text-sm font-medium capitalize", content.presentation.mode === mode && "border-transparent bg-primary/10 text-primary")} onClick={() => updateContent((draft) => { draft.presentation.mode = mode; })} type="button">{mode} mode</button>)}</div></fieldset>

      <fieldset className="space-y-3"><legend className="text-sm font-semibold">Typography</legend><div className="grid gap-3 sm:grid-cols-2">{fonts.map((font) => <button key={font.id} aria-pressed={content.presentation.font === font.id} className={cx("min-w-0 rounded-xl border p-3 text-left", content.presentation.font === font.id ? "border-transparent bg-primary/5 ring-1 ring-primary" : "border-border hover:border-primary/50")} onClick={() => updateContent((draft) => { draft.presentation.font = font.id; })} type="button"><span className="block text-lg leading-tight" style={{ fontFamily: font.heading }}>Warm Coffee & Good Company</span><span className="mt-1 block text-xs leading-5" style={{ fontFamily: font.body }}>A welcoming neighborhood café, thoughtfully made for slow mornings.</span><span className="mt-3 block text-sm font-semibold">{font.name}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{font.description}</span></button>)}</div></fieldset>

      <fieldset><legend className="mb-2 text-sm font-semibold">Public Sections</legend><p className="mb-3 text-xs text-muted-foreground">Hide a section to keep its draft content without showing it to visitors.</p><div className="space-y-1">{grouped.map((section) => <label className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm hover:bg-muted" key={section.id}><input type="checkbox" checked={section.visible} disabled={section.type === "home"} onChange={(event) => setSectionVisibility(section, event.target.checked)} />{section.navLabel}</label>)}</div></fieldset>
    </div></Panel>;

    if (toolPage === "seo") return <Panel title="SEO & Social" description="Choose how your website is described in search results and when shared."><div className="max-w-2xl space-y-5"><Field label="Page title" hint={`${content.seo.title.length}/300 characters - A concise title is easier to scan in search results.`}><input className={fieldClass} maxLength={300} value={content.seo.title} onChange={(event) => updateContent((draft) => { draft.seo.title = event.target.value; })} /></Field><Field label="Search description" hint={`${content.seo.description.length}/1,000 characters - A short summary helps visitors understand the page.`}><textarea className={fieldClass} rows={4} maxLength={1000} value={content.seo.description} onChange={(event) => updateContent((draft) => { draft.seo.description = event.target.value; })} /></Field><details className="rounded-xl border p-4"><summary className="cursor-pointer font-medium">Advanced search settings</summary><div className="mt-4 space-y-4"><Field label="Canonical URL (optional)" hint="Use this only when another URL should be treated as the primary version of this page."><input className={fieldClass} type="url" placeholder="https://example.com/page" value={content.seo.canonicalUrl ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.seo.canonicalUrl = event.target.value; else delete draft.seo.canonicalUrl; })} /></Field></div></details><section className="space-y-3 rounded-xl border p-4"><div><h3 className="font-semibold">Social sharing image</h3><p className="text-sm text-muted-foreground">Preview of the image shown when your website link is shared. Enter a public image URL.</p></div><Field label="Image URL (optional)"><input className={fieldClass} type="url" placeholder="https://example.com/share-image.jpg" value={content.seo.openGraphImageUrl ?? ""} onChange={(event) => updateContent((draft) => { if (event.target.value) draft.seo.openGraphImageUrl = event.target.value; else delete draft.seo.openGraphImageUrl; })} /></Field>{content.seo.openGraphImageUrl ? <img className="aspect-[1.91/1] max-w-lg rounded-lg border bg-muted object-cover" src={content.seo.openGraphImageUrl} alt="Social sharing image preview" onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} /> : <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No social image selected.</p>}</section></div></Panel>;

    if (toolPage === "settings") return <Panel title="Website Details" description="Manage the public address, business description, and existing design settings."><div className="max-w-2xl space-y-5"><MotionPreferenceField checked={content.settings?.disableAnimations ?? false} onChange={(disableAnimations) => updateContent((draft) => { draft.settings = { ...draft.settings, disableAnimations }; })}/>{renderHomepageSections()}<Field label="Website description"><textarea className={fieldClass} rows={4} maxLength={5000} value={content.description} onChange={(event) => updateContent((draft) => { draft.description = event.target.value; })} /></Field><Field label="Website address"><input className={fieldClass} value={content.slug} disabled /><span className="mt-2 block break-all text-xs text-muted-foreground">{publicUrl}</span></Field>{!customerRoute && <Field label="Expires on (optional)"><WebsiteExpirationPicker date={expiresOn} time={expiresAtTime} onDateChange={setExpiresOn} onTimeChange={setExpiresAtTime}/></Field>}</div></Panel>;

    if (toolPage === "images") return <Panel title="Image library" description="Upload JPEG, PNG or WebP images here, then choose them from the Menu, Gallery, or other content editors."><div className="space-y-4">{uploadedPicker}{uploadFeedbackView}<div className="grid gap-3 sm:grid-cols-2">{media.map((asset) => <article className="min-w-0 overflow-hidden rounded-xl border border-border" key={asset.id}><img className="aspect-video w-full object-cover" src={`/api/v1/websites/${encodeURIComponent(websiteId)}/media/${asset.id}`} alt={asset.originalFilename ?? `Uploaded image ${asset.id.slice(0, 8)}`} /><div className="space-y-2 p-3"><p className="truncate text-sm font-medium">{asset.originalFilename ?? `Image ${asset.id.slice(0, 8)}`}</p><p className="text-xs text-muted-foreground">{Math.round(asset.sizeBytes / 1024)} KiB · {asset.width} × {asset.height}px · {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(asset.createdAt))}</p><p className="text-xs">{asset.referencedByDraft ? "Used in draft" : "Unused in draft"}{asset.referencedByPublishedVersion ? " · used in published version" : ""}</p><button className="min-h-9 text-xs text-destructive underline disabled:opacity-40" disabled={asset.referencedByDraft || asset.referencedByPublishedVersion} onClick={() => void (async () => { if (!window.confirm("Delete this unused uploaded image from the library?")) return; try { await deleteWebsiteMedia(websiteId, asset.id); setMedia((items) => items.filter((item) => item.id !== asset.id)); } catch (cause) { notify.failure(cause, "Image could not be deleted."); } })()} type="button">Delete unused upload</button></div></article>)}</div>{media.length === 0 && <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">Your image library is empty. Upload a JPEG, PNG or WebP to use it in the website.</p>}</div></Panel>;
    return <Panel title="Choose a section" description="Select a section from the left to edit its content." />;
  };

  const studioSkin = studioSkinFor(content.presentation.design);
  if (studioSkin && opensInTemplateStudio) {
    const resolveMedia = (url: string) => url.startsWith("/media/") ? `/api/v1/websites/${encodeURIComponent(websiteId)}/media/${url.slice(7)}` : url;
    const pending = publication?.approvalRequest?.status === "pending";
    const stateLabel = !publication ? "" : pending ? "Waiting for administrator approval to publish."
      : !publication.publishedVersionId ? "Not published yet. Save, then publish to put the website online."
      : publication.hasUnpublishedChanges || dirty ? `Published version ${publication.versionNumber ?? ""} is live; your newer changes are not published yet.`
      : `Live · version ${publication.versionNumber ?? ""}, everything is published.`;
    return <TemplateStudio skin={studioSkin} content={content} update={update} host={{
        context: "customer",
        backHref: customerRoute ? "/customer/dashboard" : `/admin/websites/${websiteId}`,
        backLabel: customerRoute ? "Dashboard" : "Website",
        heading: record.slug,
        canEdit,
        saving,
        dirty,
        error: error || undefined,
        notice: publishSaveWarning && dirty ? "Save your changes first, then publish." : notice || undefined,
        validationIssues,
        onSave: () => void save(),
        saveLabel: "Save draft",
        publish: canPublish ? { available: !dirty && Boolean(publication) && !pending, publishing, onPublish: openPublishDialog, stateLabel, liveUrl: publication?.publishedVersionId ? publicUrl : undefined } : undefined,
        media: {
          uploads: media.map((asset) => ({ url: asset.imageUrl, label: asset.originalFilename ?? "Uploaded photo" })),
          resolve: resolveMedia,
          previewBasePath: `/api/v1/websites/${encodeURIComponent(websiteId)}/media`,
          ...(access?.freeDraft ? { maxUploadBytes: FREE_DRAFT_MEDIA_LIMITS.maxFileBytes } : {}),
          upload: canEdit ? async (file) => { const asset = await uploadWebsiteMedia(websiteId, file); setMedia((current) => [asset, ...current.filter((item) => item.id !== asset.id)]); return { url: asset.imageUrl, label: asset.originalFilename ?? file.name }; } : undefined,
        },
        siteAddress: publicUrl,
        detailsExtras: customerRoute ? undefined : <div className="ts-field"><span>Expires on (optional)</span><WebsiteExpirationPicker date={expiresOn} time={expiresAtTime} onDateChange={setExpiresOn} onTimeChange={setExpiresAtTime}/><small>Only platform administrators can change this.</small></div>,
        overlays: publishDialogOpen ? <ConfirmationDialog title="Publish this website?" description="You are about to publish the saved draft. Visitors will be able to see the updated website." confirmLabel="Publish website" busy={publishing} error={publishError || undefined} onCancel={() => { if (!publishing) setPublishDialogOpen(false); }} onConfirm={() => void publish()} /> : undefined,
      }} />;
  }

  return <div className="editor-workspace-page min-w-0">
    <div className="mt-3 flex rounded-lg border border-border bg-card p-1 md:hidden" data-tour="view-switch" role="tablist" aria-label="Builder view">{(["edit", "preview"] as const).map((mode) => <button key={mode} aria-selected={mobileMode === mode} className={cx("min-h-10 flex-1 rounded-md text-sm font-medium capitalize", mobileMode === mode && "bg-primary text-primary-foreground")} onClick={() => setMobileMode(mode)} role="tab" type="button">{mode}</button>)}</div>

    <div className="editor-workspace-container min-w-0">
    <header className="editor-workspace-header sticky top-0 z-30 border-b border-border bg-background/95 px-2 py-2 backdrop-blur sm:px-4 sm:py-3">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 sm:flex-1"><h1 className="truncate text-base font-semibold" title={content.businessName}>{content.businessName}</h1><div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><span className="truncate" aria-label="Current editing location">{breadcrumb}</span></div></div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-start gap-2 sm:justify-end">
          {dirty && <span className="rounded-full bg-warning-soft px-2 py-1 text-xs font-medium text-warning" role="status">Unsaved changes</span>}
          {publishSaveWarning && <span className="editor-publish-save-guidance" id="publish-save-guidance" role="status">You have unsaved changes. Save your draft before publishing.</span>}
          {canManageWebsiteSettings && <Link className={cx("inline-flex", editorToolbarControlClass, "border border-border bg-card text-foreground hover:bg-muted")} to={`${customerRoute ? "/customer" : "/admin"}/websites/${websiteId}/settings`}>Website settings</Link>}
          {publication?.publishedVersionId && <a className={cx("inline-flex", editorToolbarControlClass, "border border-border bg-card text-foreground hover:bg-muted")} href={publicUrl} target="_blank" rel="noopener noreferrer" title={publicUrl}>Live website</a>}
          <button className={cx("hidden", editorToolbarControlClass, "border border-border bg-card text-foreground hover:bg-muted md:inline-flex")} aria-expanded={!previewCollapsed} aria-controls="live-preview-panel" onClick={() => setPreviewCollapsed((collapsed) => !collapsed)} type="button">{previewCollapsed ? "Show preview" : "Hide preview"}</button>
          {canEdit && <button aria-busy={saving} aria-describedby={publishSaveWarning ? "publish-save-guidance" : undefined} className={cx("inline-flex", editorToolbarControlClass, "border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed", saveButtonHighlighted && "editor-save-button--attention")} disabled={!dirty || saving || publishing || (membershipRole === "editor" && expirationChanged)} onClick={() => void save()} data-tour="save" ref={saveButtonRef} type="button"><Save className="size-4 shrink-0" />{saving ? "Saving…" : "Save draft"}</button>}
          {canPublish && <button aria-busy={publishing} aria-describedby={publishSaveWarning ? "publish-save-guidance" : undefined} className={cx("inline-flex", editorToolbarControlClass, "bg-primary text-primary-foreground hover:bg-primary/90")} data-tour="publish" disabled={saving || publishing || !publication} onClick={openPublishDialog} title={dirty ? "Save all changes before publishing." : undefined} type="button"><Eye className="size-4 shrink-0" />{publishing ? "Publishing…" : publication?.publishedVersionId ? "Publish saved draft" : "Publish"}</button>}
          <button className={cx("inline-flex", editorToolbarControlClass, "border border-border bg-card text-foreground hover:bg-muted")} data-tour="help" onClick={tour.start} title={guidance.tour.help} type="button"><CircleHelp className="size-4 shrink-0" aria-hidden="true" />{tour.seen ? guidance.tour.restart : guidance.tour.start}</button>
          <ThemeToggle className="shrink-0" />
        </div>
      </div>
    </header>
    <div className={cx("editor-workspace-grid grid min-w-0 gap-4", previewCollapsed && "editor-workspace-grid--preview-collapsed", editorNavigationCollapsed && "editor-workspace-grid--navigation-collapsed")}>
      <aside data-tour="sections" className={cx("editor-workspace-navigation min-w-0 bg-card p-2", editorNavigationCollapsed && "editor-workspace-navigation--collapsed", mobileMode !== "edit" && "hidden md:block")}>
        <EditorNavigation
          content={content}
          selectedSectionId={selected}
          selectedPageId={selectedPageId}
          toolPage={toolPage}
          onSelectHome={selectHomePage}
          onSelectHomeSection={selectHomeSection}
          onSelectMenu={selectMenu}
          onSelectTool={selectTool}
          onSelectPage={selectPage}
          onCreatePage={createPage}
          canCreatePages={canCreatePages}
          collapsed={editorNavigationCollapsed}
          showCollapseControl
          onToggleCollapsed={() => setEditorNavigationCollapsed((collapsed) => !collapsed)}
        />
      </aside>

      <main data-tour="editor" className={cx("min-w-0", mobileMode !== "edit" && "hidden md:block")}>
        {lifecycleAccess?.account.status === "manually_deactivated" && <p className="mx-3 mt-3 rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm leading-6 text-danger" role="status"><strong>Business Plus is manually deactivated.</strong> Paid editing and publishing access is inactive. {lifecycleAccess.editing.available ? "An active subscription or eligible trial provides editing access." : "Start an active subscription or eligible trial to regain access."}</p>}
        <div className="editor-workspace-editor-content">{error && <p className="mb-3 rounded-lg bg-danger-soft p-3 text-sm text-danger" role="alert">{error} <button className="ml-2 underline" onClick={() => void load(activeLoad.current?.signal)} type="button">Reload</button></p>}{catalogLoading&&<p className="mb-3 rounded-lg border p-3 text-sm text-muted-foreground" role="status">Loading this website’s product catalog…</p>}{catalogError&&<p className="mb-3 rounded-lg bg-danger-soft p-3 text-sm text-danger" role="alert">Product catalog could not be loaded: {catalogError} <button className="ml-2 underline" onClick={() => void loadCatalog(activeLoad.current?.signal)} type="button">Retry</button></p>}{notice && <p className="mb-3 rounded-lg bg-success-soft p-3 text-sm text-success" role="status">{notice}</p>}{membershipRole === "viewer" && <p className="mb-3 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">Viewer access is read-only.</p>}{membershipRole === "editor" && <p className="mb-3 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning" role="status">Editors can change content but cannot publish or change website settings.</p>}{validationIssues.length > 0 && <div className="mb-3 rounded-lg bg-warning-soft p-4 text-sm text-warning" role="alert"><p className="font-semibold">Review these fields before saving:</p><ul className="mt-2 list-inside list-disc">{validationIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul></div>}{needsLegacyUpgrade && <p className="mb-3 rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs leading-5 text-warning" role="status">This existing website uses the previous editor format. Its content and published version are preserved. Save once to upgrade this draft to the visual builder format.</p>}<fieldset disabled={!canEdit} className="min-w-0 disabled:opacity-80">{renderSectionEditor()}</fieldset></div>
      </main>

      {previewExpanded && <button className="fixed inset-0 z-[55] cursor-default bg-black/55" aria-label="Close expanded preview" onClick={() => setPreviewExpanded(false)} type="button" />}
      <aside id="live-preview-panel" role={previewExpanded ? "dialog" : undefined} aria-modal={previewExpanded || undefined} className={cx("editor-workspace-preview min-w-0", mobileMode !== "preview" && "hidden md:block", previewExpanded && "fixed inset-3 z-[60] overflow-auto rounded-xl bg-background p-2 shadow-overlay")} aria-label="Live website preview">
        <div className={cx("overflow-hidden rounded-xl border border-border bg-card", previewExpanded && "max-h-full")}>
          <div className="space-y-3 border-b border-border p-3 sm:p-4"><div className="flex items-start justify-between gap-2"><div><h2 className="text-sm font-semibold">Live preview</h2><p className="mt-1 text-xs text-muted-foreground">Registered café design · updates as you edit</p></div><div className="flex rounded-lg border p-0.5" role="group" aria-label="Preview content"><button aria-pressed={previewMode === "draft"} className={cx("rounded px-2 py-1.5 text-xs", previewMode === "draft" && "bg-muted font-semibold")} onClick={() => setPreviewMode("draft")} type="button">Draft</button><button aria-pressed={previewMode === "published"} className={cx("rounded px-2 py-1.5 text-xs", previewMode === "published" && "bg-muted font-semibold")} disabled={!publishedPreviewAvailable} onClick={() => setPreviewMode("published")} type="button">Live</button></div></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1" data-tour="preview-devices" role="group" aria-label="Preview device">{(["desktop", "tablet", "mobile"] as const).map((kind) => { const Icon = kind === "desktop" ? Monitor : kind === "tablet" ? Tablet : Smartphone; return <button key={kind} aria-label={`${kind} preview in a ${previewFrame.width} by ${previewFrame.height} frame`} aria-pressed={device === kind} className={cx("inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs capitalize", device === kind ? "bg-primary text-primary-foreground" : "hover:bg-muted")} onClick={() => setDevice(kind)} type="button"><Icon size={14} />{kind}</button>; })}</div><span className="text-xs tabular-nums text-muted-foreground">Frame {previewFrame.width} × {previewFrame.height}px</span></div>
            <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background p-1.5"><button aria-label="Go to preview homepage" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-muted" onClick={() => setPreviewNavigatedPath(previewBasePath)} title="Homepage" type="button"><House size={15} /></button><div className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-muted/50 px-2.5 py-2 text-xs text-muted-foreground"><Globe size={14} className="shrink-0" /><span className="min-w-0 truncate" aria-label="Preview address" title={previewAddress}>{previewAddress}</span></div><button aria-label="Refresh preview" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-muted" onClick={() => setPreviewRefreshVersion((version) => version + 1)} title="Refresh preview" type="button"><RefreshCw size={15} /></button><button aria-label={previewExpanded ? "Close expanded preview" : "Expand preview"} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-muted" onClick={() => setPreviewExpanded((expanded) => !expanded)} title={previewExpanded ? "Close expanded preview" : "Expand preview"} type="button">{previewExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button></div>
          </div>
          <div className="bg-muted/50 p-3" style={{ maxHeight: previewExpanded ? "calc(100vh - 12rem)" : undefined, overflow: previewExpanded ? "auto" : undefined }}>
            {previewContent && previewRenderer ? <CafePreviewFrame key={`${previewMode}-${device}-${previewRefreshVersion}`} renderer={previewRenderer} content={previewContent} generatedDesignConfig={previewMode === "published" ? publication?.publishedGeneratedDesignConfig ?? undefined : previewGeneratedDesignConfig} platformBrandingEnabled={access?.entitlements?.features.find((feature) => feature.key === "remove_branding")?.value !== true} routePath={previewRoutePath} basePath={previewBasePath} mediaBasePath={previewMode === "draft" ? `/api/v1/websites/${encodeURIComponent(websiteId)}/media` : undefined} width={previewDevicePresets[device].width} viewportHeight={previewDevicePresets[device].height} label={`${previewMode} ${device} preview`} onNavigate={navigatePreview} focus={selectedSection && selectedSection.type !== "menu" && !toolPage ? previewFocus : undefined} /> : <p className="p-6 text-center text-sm text-muted-foreground" role="status">{loading ? "Loading preview…" : "Preview is unavailable for this website."}</p>}
          </div>
          <p className="px-3 pb-3 text-xs leading-5 text-muted-foreground">Rendered at {previewDevicePresets[device].width} × {previewDevicePresets[device].height} CSS pixels, scaled to frame width. Scroll to explore the page.</p>
        </div>
      </aside>
    </div>
    </div>

    {publishDialogOpen && <ConfirmationDialog title="Publish this website?" description="You are about to publish the saved draft. Visitors will be able to see the updated website." confirmLabel="Publish website" busy={publishing} error={publishError || undefined} onCancel={() => { if (!publishing) setPublishDialogOpen(false); }} onConfirm={() => void publish()} />}
    {tour.open && <GuidedTour steps={tourSteps} narrow={typeof window !== "undefined" && window.innerWidth < 768} onClose={tour.close} />}
  </div>;
}

function Panel({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <section className="min-h-full min-w-0 py-1" aria-labelledby="builder-panel-title"><div className="mb-5 border-b border-border pb-4"><h2 id="builder-panel-title" className="text-xl font-semibold tracking-tight">{title}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p></div>{children}</section>;
}
