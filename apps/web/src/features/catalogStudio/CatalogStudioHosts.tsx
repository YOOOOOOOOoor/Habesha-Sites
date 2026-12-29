import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  FREE_DRAFT_MEDIA_LIMITS,
  CafeWebsiteContentV3Schema, CafeWebsiteEditorContentV3Schema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema, UpdateWebsiteEditorInputSchema,
  bundledRestaurantPhotoUrl, createRestaurantAppearanceDefaults, createRestaurantRendererCopyDefaults,
  type CafeWebsiteContentV3, type CustomerDashboard, type PersonalWebsiteContentV1, type Product, type ProductCategory, type SharedWebsiteContentV1,
  type WebsiteEditorAccess, type WebsiteEditorData, type WebsiteMediaAsset, type WebsitePublication,

} from "@habesha/contracts";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { resolvePublicRenderer, type PublicRendererContext } from "@/templates/rendererRegistry";
import { findPortfolioProject, PORTFOLIO_RENDERER_KEY } from "@/templates/personal/portfolioProjectRoutes";
import { deleteTemplateDefaultImage, fetchTemplateDefault, saveTemplateDefault, uploadTemplateDefaultImage } from "@/features/admin/templateDefaultsApi";
import {
  createWebsiteProduct, createWebsiteProductCategory, deleteWebsiteProduct, deleteWebsiteProductCategory, fetchWebsiteEditorAccess, fetchWebsiteMedia,
  fetchWebsiteProducts, fetchWebsitePublication, publishWebsite, updateWebsiteEditorContent, updateWebsiteProduct, uploadWebsiteMedia,
} from "@/features/websites/websiteApi";
import { fetchCustomerDashboard } from "@/features/customer/customerApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { syncHomeNavigation } from "@/features/templateStudio/studioContent";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { ApiError } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { CatalogStudio, type CatalogHost } from "./CatalogStudio";
import { catalogSkinFor, type CatalogTemplateId } from "./catalogSkins";
import { renderRestaurantView } from "./RestaurantStudioViews";
import { renderPersonalView } from "./PersonalStudioViews";
import { renderStoreView, slugify, type ProductChannel } from "./StoreStudioViews";

/** The five templates edited in the catalog studio. */
export const catalogStudioTemplateIds: readonly CatalogTemplateId[] = ["restaurant-heritage", "restaurant-modern", "personal-portfolio", "personal-brand", "ecommerce-brutalist"];
export const isCatalogStudioTemplate = (templateId?: string | null): templateId is CatalogTemplateId => Boolean(templateId && (catalogStudioTemplateIds as readonly string[]).includes(templateId));

type AnyContent = SharedWebsiteContentV1 | PersonalWebsiteContentV1 | CafeWebsiteContentV3;
type Family = "shared" | "personal" | "store";
const familyOf = (templateId: CatalogTemplateId): Family => templateId.startsWith("restaurant-") ? "shared" : templateId.startsWith("personal-") ? "personal" : "store";

const mediaPattern = /^\/media\/([0-9a-f-]{36})$/u;
const mediaId = (value?: string) => value?.trim().match(mediaPattern)?.[1];
/** Every uploaded image (`/media/<id>`) the content refers to, wherever it sits. */
function mediaIdsIn(value: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (entry: unknown) => {
    if (typeof entry === "string") { const id = mediaId(entry); if (id) ids.add(id); }
    else if (Array.isArray(entry)) entry.forEach(visit);
    else if (entry && typeof entry === "object") Object.values(entry).forEach(visit);
  };
  visit(value);
  return ids;
}
const errorText = (cause: unknown, fallback: string) => cause instanceof ApiError && cause.details?.length
  ? `${cause.message}: ${cause.details.slice(0, 3).map((detail) => `${detail.path.join(" · ") || "content"} – ${detail.message}`).join("; ")}`
  : cause instanceof Error ? cause.message : fallback;
/** A failed action as a red toast; a rejected request with field details keeps those details. */
const notifyFailure = (cause: unknown, fallback: string, retry?: () => void) => cause instanceof ApiError && cause.details?.length
  ? notify.error(errorText(cause, fallback))
  : notify.failure(cause, fallback, { retry });
const issueText = (issues: Array<{ path: PropertyKey[]; message: string }>) => issues.slice(0, 4).map((issue) => `${issue.path.map(String).join(" · ") || "content"}: ${issue.message}`).join(" · ");

/** Restaurant renderers read their fixed copy and palette from the content; start the editor with the template's defaults filled in. */
function prepareShared(content: SharedWebsiteContentV1, templateId: CatalogTemplateId): SharedWebsiteContentV1 {
  const draft = structuredClone(content);
  const style = templateId === "restaurant-heritage" ? "luxury" : "modern";
  const restaurant = (draft.modules.restaurant ??= { version: 1 });
  restaurant.rendererCopy = { ...createRestaurantRendererCopyDefaults(style), ...restaurant.rendererCopy };
  if (style === "modern") delete restaurant.rendererCopy["about.title"];
  const appearance = createRestaurantAppearanceDefaults(style);
  restaurant.appearance = { ...appearance, ...restaurant.appearance, palette: { ...appearance.palette, ...restaurant.appearance?.palette }, typography: { ...appearance.typography, ...restaurant.appearance?.typography } };
  return draft;
}
function prepare(content: unknown, templateId: CatalogTemplateId): AnyContent {
  const family = familyOf(templateId);
  if (family === "shared") return prepareShared(SharedWebsiteContentV1Schema.parse(content), templateId);
  if (family === "personal") return PersonalWebsiteContentV1Schema.parse(content);
  return CafeWebsiteContentV3Schema.parse(content);
}
/** Checks the content against its contract before it is sent; returns the parsed content or a readable problem. */
function validate(content: AnyContent, templateId: CatalogTemplateId): { ok: true; content: AnyContent } | { ok: false; message: string } {
  const family = familyOf(templateId);
  const result = family === "shared" ? SharedWebsiteContentV1Schema.safeParse(content)
    : family === "personal" ? PersonalWebsiteContentV1Schema.safeParse(content)
    : CafeWebsiteEditorContentV3Schema.safeParse(content);
  return result.success ? { ok: true, content: result.data as AnyContent } : { ok: false, message: `Some fields need attention before saving — ${issueText(result.error.issues)}` };
}

/** The renderer context for a full preview path (`/site/<slug>/...`). */
function contextBuilder(templateId: CatalogTemplateId, resolve: (url: string) => string, mediaBasePath: string, basePath: string, live?: { products: Product[]; categories: ProductCategory[] }) {
  const template = builtInTemplateCatalog.find((entry) => entry.id === templateId)!;
  return (content: AnyContent, path: string, navigate: (path: string) => void): PublicRendererContext => {
    const relative = path === basePath ? "/" : path.startsWith(`${basePath}/`) ? path.slice(basePath.length).split(/[?#]/u)[0]! : "/";
    let shown: unknown = content;
    let personal: Pick<PublicRendererContext, "personalPage" | "personalProject"> = {};
    if (familyOf(templateId) === "personal" && relative !== "/") {
      const personalContent = content as PersonalWebsiteContentV1;
      const normalized = relative.replace(/\/+$/u, "") || "/";
      const personalPage = personalContent.pages.find((page) => (page.path.replace(/\/+$/u, "") || "/") === normalized);
      const personalProject = !personalPage && template.rendererKey === PORTFOLIO_RENDERER_KEY ? findPortfolioProject(personalContent, normalized) : undefined;
      personal = { ...(personalPage ? { personalPage } : {}), ...(personalProject ? { personalProject } : {}) };
    }
    if (live && familyOf(templateId) === "store") {
      const store = content as CafeWebsiteContentV3;
      shown = { ...store, productCatalog: { ...store.productCatalog, categories: live.categories, products: live.products.filter((product) => product.publicationStatus === "published") } };
    }
    return {
      template, content: shown, ...personal, designConfiguration: template.defaultDesign, mode: "preview",
      media: { basePath: mediaBasePath, resolve: (source) => resolve(typeof source === "string" ? source : source.url) },
      navigation: { path, navigate }, actions: {},
    };
  };
}

function useUnsavedGuard(dirty: boolean, message: string) {
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = message; return message; };
    const intercept = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin === window.location.origin && destination.pathname === window.location.pathname && destination.search === window.location.search) return;
      if (!window.confirm(message)) { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", intercept, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", intercept, true); };
  }, [dirty, message]);
}

function viewRenderer(templateId: CatalogTemplateId, channel?: ProductChannel) {
  const family = familyOf(templateId);
  // The views are typed per family; the host only ever passes the content of that family.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  if (family === "shared") return (view: string, api: any) => renderRestaurantView(view, api);
  if (family === "personal") return (view: string, api: any) => renderPersonalView(view, api);
  return (view: string, api: any) => renderStoreView(view, api, channel!);
  /* eslint-enable @typescript-eslint/no-explicit-any */
}
const titleOf = (content: AnyContent) => "businessName" in content ? content.businessName : content.identity.name;
const slugOf = (content: AnyContent, fallback: string) => "slug" in content && typeof content.slug === "string" ? content.slug : fallback;

/* ------------------------------------------------------------------ admin: template defaults */

/** Content-mode product channel: products and categories are part of the template defaults and saved with them. */
function useContentProducts(content: CafeWebsiteContentV3 | undefined, update: (mutate: (draft: CafeWebsiteContentV3) => void) => void): ProductChannel {
  const catalog = content?.productCatalog;
  return {
    mode: "content",
    products: catalog?.products ?? [],
    categories: [...(catalog?.categories ?? [])].sort((a, b) => a.order - b.order),
    busy: false,
    saveProduct: async (product, isNew) => {
      const now = new Date().toISOString();
      update((draft) => {
        const list = draft.productCatalog.products;
        const next = { ...product, updatedAt: now, ...(isNew ? { createdAt: now } : {}) };
        const index = list.findIndex((entry) => entry.id === product.id);
        if (index >= 0) list[index] = next; else list.push(next);
      });
      return true;
    },
    deleteProduct: async (productId) => { update((draft) => { draft.productCatalog.products = draft.productCatalog.products.filter((entry) => entry.id !== productId); }); return true; },
    addCategory: async (name) => {
      update((draft) => {
        const categories = draft.productCatalog.categories;
        const taken = new Set(categories.map((entry) => entry.slug));
        let slug = slugify(name); let n = 2;
        while (taken.has(slug)) slug = `${slugify(name)}-${n++}`;
        categories.push({ id: crypto.randomUUID(), name: name.trim(), slug, order: categories.length });
      });
      return true;
    },
    deleteCategory: async (categoryId) => {
      update((draft) => {
        draft.productCatalog.categories = draft.productCatalog.categories.filter((entry) => entry.id !== categoryId).map((entry, order) => ({ ...entry, order }));
        for (const product of draft.productCatalog.products) if (product.categoryId === categoryId) product.categoryId = null;
      });
      return true;
    },
    renameCategory: (categoryId, name) => update((draft) => { const category = draft.productCatalog.categories.find((entry) => entry.id === categoryId); if (category) category.name = name; }),
    moveCategory: (from, to) => update((draft) => {
      const sorted = [...draft.productCatalog.categories].sort((a, b) => a.order - b.order);
      if (to < 0 || to >= sorted.length) return;
      const [moved] = sorted.splice(from, 1); sorted.splice(to, 0, moved!);
      draft.productCatalog.categories = sorted.map((entry, order) => ({ ...entry, order }));
    }),
  };
}

export function AdminCatalogStudio({ templateId }: { templateId: CatalogTemplateId }) {
  const skin = catalogSkinFor(templateId)!;
  const template = builtInTemplateCatalog.find((entry) => entry.id === templateId)!;
  const renderer = resolvePublicRenderer(template.rendererKey);
  const [content, setContent] = useState<AnyContent>();
  const [saved, setSaved] = useState<AnyContent>();
  const [revision, setRevision] = useState<number>();
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadedIds, setUploadedIds] = useState<Set<string>>(() => new Set());
  const dirty = Boolean(content && saved && JSON.stringify(content) !== JSON.stringify(saved));
  useUnsavedGuard(dirty, "You have unsaved template defaults. Leave this page and discard your changes?");

  const load = useCallback(async () => {
    setLoadError(""); setError("");
    try {
      const item = await fetchTemplateDefault(templateId);
      const initial = prepare(item.content, templateId);
      setContent(initial); setSaved(initial); setRevision(item.revision); setUploadedIds(new Set());
    } catch (cause) { setLoadError(errorText(cause, "Template defaults could not be loaded.")); }
  }, [templateId]);
  useEffect(() => { void load(); }, [load]);

  const update = useCallback((mutate: (draft: AnyContent) => void) => {
    setContent((current) => {
      if (!current) return current;
      const next = structuredClone(current); mutate(next);
      if (familyOf(templateId) === "store") syncHomeNavigation(next as CafeWebsiteContentV3);
      return next;
    });
    setNotice("");
  }, [templateId]);
  const storeUpdate = useCallback((mutate: (draft: CafeWebsiteContentV3) => void) => update((draft) => mutate(draft as CafeWebsiteContentV3)), [update]);
  const contentProducts = useContentProducts(familyOf(templateId) === "store" ? content as CafeWebsiteContentV3 | undefined : undefined, storeUpdate);

  const resolve = useCallback((url: string) => { const id = mediaId(url); return id ? `/api/v1/admin/template-defaults/${encodeURIComponent(templateId)}/media/${id}` : bundledRestaurantPhotoUrl(url); }, [templateId]);
  const save = async () => {
    if (!content || revision === undefined || saving) return;
    const checked = validate(content, templateId);
    if (!checked.ok) { notify.error(checked.message, { id: "form-errors" }); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await saveTemplateDefault(templateId, { expectedRevision: revision, content: checked.content });
      const next = prepare(result.content, templateId);
      // Remove uploads that are no longer used by the saved defaults (and never by existing websites: they hold their own copies).
      const unused = new Set([...uploadedIds, ...mediaIdsIn(saved)]);
      for (const id of mediaIdsIn(result.content)) unused.delete(id);
      const cleanup = await Promise.allSettled([...unused].map((id) => deleteTemplateDefaultImage(templateId, id)));
      setContent(next); setSaved(next); setRevision(result.revision); setUploadedIds(new Set());
      setNotice(cleanup.some((entry) => entry.status === "rejected")
        ? "Defaults saved. Some unused images could not be removed."
        : "Defaults saved. New websites start from these; existing websites keep their own content.");
    } catch (cause) {
      const message = errorText(cause, "Defaults could not be saved. Your edits are still here.");
      if (message.includes("changed")) setError(`${message} Reload to get the latest defaults (your unsaved edits will be lost).`);
      else notifyFailure(cause, "Defaults could not be saved. Your edits are still here.", () => void save());
    } finally { setSaving(false); }
  };

  const basePath = `/site/${content ? slugOf(content, templateId) : templateId}`;
  const buildContext = useMemo(() => contextBuilder(templateId, resolve, `/api/v1/admin/template-defaults/${encodeURIComponent(templateId)}/media`, basePath), [templateId, resolve, basePath]);
  const render = useMemo(() => viewRenderer(templateId, contentProducts), [templateId, contentProducts]);

  if (!content) return <main className="mx-auto max-w-2xl p-6" aria-live="polite">
    {loadError ? <div role="alert" className="rounded-card border border-danger/30 bg-card p-6"><h1 className="text-xl font-semibold">Could not load {template.displayName}</h1><p className="mt-2 text-sm text-danger">{loadError}</p><div className="mt-4 flex gap-2"><button type="button" className="rounded-lg border px-4 py-2 text-sm font-semibold" onClick={() => void load()}>Try again</button><Link className="rounded-lg border px-4 py-2 text-sm font-semibold" to="/admin/templates">Template Library</Link></div></div>
      : <p role="status" className="text-sm text-muted-foreground">Loading {template.displayName} defaults…</p>}
  </main>;

  const uploads = [...new Set([...mediaIdsIn(content), ...uploadedIds])].map((id, index) => ({ url: `/media/${id}`, label: `Uploaded image ${index + 1}` }));
  const host: CatalogHost = {
    context: "admin",
    backHref: "/admin/templates",
    backLabel: "Templates",
    heading: `Template defaults · revision ${revision ?? "–"}`,
    canEdit: true,
    saving,
    dirty,
    error: error || undefined,
    notice: notice || (dirty ? "Unsaved defaults. Saving affects only websites created afterwards — existing websites keep their own content." : undefined),
    onSave: () => void save(),
    saveLabel: "Save defaults",
    media: {
      uploads, resolve,
      upload: async (file) => { const asset = await uploadTemplateDefaultImage(templateId, file); setUploadedIds((current) => new Set(current).add(asset.id)); return { url: asset.imageUrl, label: file.name }; },
    },
  };
  return <CatalogStudio<AnyContent> skin={skin} content={content} update={update} host={host} renderView={render} renderer={renderer} buildContext={buildContext} basePath={basePath} title={titleOf(content)} />;
}

/* ------------------------------------------------------------------ customer: their own website */

/** Live product channel: a customer's products are records of their store, saved one at a time. */
function useLiveProducts(websiteId: string, enabled: boolean, revisionRef: React.MutableRefObject<number>, onRevision: (revision: number) => void): ProductChannel & { reload: () => Promise<void> } {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const reload = useCallback(async () => {
    if (!enabled) return;
    try { const catalog = await fetchWebsiteProducts(websiteId); setProducts(catalog.products); setCategories([...catalog.categories].sort((a, b) => a.order - b.order)); setError(undefined); }
    catch (cause) { setError(errorText(cause, "Products could not be loaded.")); }
  }, [enabled, websiteId]);
  useEffect(() => { void reload(); }, [reload]);
  const run = async (task: () => Promise<number>, failure: string) => {
    setBusy(true);
    try { const revision = await task(); revisionRef.current = revision; onRevision(revision); await reload(); return true; }
    catch (cause) { notifyFailure(cause, failure, () => void run(task, failure)); return false; }
    finally { setBusy(false); }
  };
  return {
    mode: "live", products, categories, busy, error, reload,
    saveProduct: (product, isNew) => run(async () => {
      const { id, createdAt, updatedAt, ...input } = product; void createdAt; void updatedAt;
      const result = isNew ? await createWebsiteProduct(websiteId, input, revisionRef.current) : await updateWebsiteProduct(websiteId, id, input, revisionRef.current);
      return result.revision;
    }, "The product could not be saved."),
    deleteProduct: (productId) => run(() => deleteWebsiteProduct(websiteId, productId, revisionRef.current), "The product could not be removed."),
    addCategory: (name) => run(async () => {
      const taken = new Set(categories.map((entry) => entry.slug));
      let slug = slugify(name); let n = 2;
      while (taken.has(slug)) slug = `${slugify(name)}-${n++}`;
      return (await createWebsiteProductCategory(websiteId, { name: name.trim(), slug, order: categories.length }, revisionRef.current)).revision;
    }, "The category could not be added."),
    deleteCategory: (categoryId) => run(() => deleteWebsiteProductCategory(websiteId, categoryId, revisionRef.current), "The category could not be removed."),
  };
}

export function CustomerCatalogStudio({ initial, initialPublication, websiteId }: { initial: WebsiteEditorData; initialPublication?: WebsitePublication; websiteId: string }) {
  const templateId = initial.catalogTemplateId as CatalogTemplateId;
  const skin = catalogSkinFor(templateId)!;
  const template = builtInTemplateCatalog.find((entry) => entry.id === templateId)!;
  const renderer = resolvePublicRenderer(template.rendererKey);
  const location = useLocation();
  const customerRoute = location.pathname.startsWith("/customer/");
  const [record, setRecord] = useState(initial);
  const [content, setContent] = useState<AnyContent>(() => prepare(initial.content, templateId));
  const [saved, setSaved] = useState<AnyContent>(() => prepare(initial.content, templateId));
  const [access, setAccess] = useState<WebsiteEditorAccess>();
  const [lifecycle, setLifecycle] = useState<CustomerDashboard["websites"][number]["access"]>();
  const [publication, setPublication] = useState<WebsitePublication | undefined>(initialPublication);
  const [media, setMedia] = useState<WebsiteMediaAsset[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const revisionRef = useRef(initial.revision);
  const dirty = JSON.stringify(content) !== JSON.stringify(saved);
  useUnsavedGuard(dirty, "You have unsaved changes. Leave this editor and discard them?");

  useEffect(() => {
    let active = true;
    void fetchWebsiteEditorAccess(websiteId).then((value) => { if (active) setAccess(value); }).catch(() => { /* the save and publish APIs still enforce access */ });
    void fetchWebsiteMedia(websiteId).then((value) => { if (active) setMedia(value); }).catch(() => { /* the picker still offers uploads */ });
    return () => { active = false; };
  }, [websiteId]);
  useEffect(() => {
    if (!customerRoute) return;
    let active = true;
    const refresh = () => { if (document.visibilityState === "visible") void fetchCustomerDashboard().then((dashboard) => { if (active) setLifecycle(dashboard.websites.find((website) => website.id === websiteId)?.access); }).catch(() => undefined); };
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [customerRoute, websiteId]);

  const role = access?.role ?? "viewer";
  const canEdit = role !== "viewer" && (!customerRoute || lifecycle?.editing.available === true);
  const canPublish = (role === "admin" || role === "owner") && (!customerRoute || lifecycle?.publishing.available === true);
  const refreshPublication = useCallback(async () => { try { setPublication(await fetchWebsitePublication(websiteId)); } catch { /* shown on next load */ } }, [websiteId]);
  const onProductRevision = useCallback((revision: number) => { setRecord((current) => ({ ...current, revision })); void refreshPublication(); }, [refreshPublication]);
  const live = useLiveProducts(websiteId, familyOf(templateId) === "store", revisionRef, onProductRevision);

  const update = useCallback((mutate: (draft: AnyContent) => void) => {
    setContent((current) => {
      const next = structuredClone(current); mutate(next);
      if (familyOf(templateId) === "store") syncHomeNavigation(next as CafeWebsiteContentV3);
      return next;
    });
    setNotice("");
  }, [templateId]);

  const save = async () => {
    if (!canEdit || saving || publishing) return;
    const checked = validate(content, templateId);
    if (!checked.ok) { notify.error(checked.message, { id: "form-errors" }); return; }
    const input = UpdateWebsiteEditorInputSchema.safeParse({ expectedRevision: revisionRef.current, expiresAt: record.expiresAt, content: checked.content, catalogTemplateId: templateId });
    if (!input.success) { notify.error(`Some fields need attention before saving — ${issueText(input.error.issues)}`, { id: "form-errors" }); return; }
    setSaving(true); setError(""); setNotice("");
    const submitted = content;
    try {
      const result = await updateWebsiteEditorContent(websiteId, input.data);
      revisionRef.current = result.revision;
      setRecord(result);
      const next = prepare(result.content, templateId);
      setSaved(next);
      setContent((current) => current === submitted ? next : current);
      setNotice("Draft saved. Visitors see the published version until you publish.");
      await refreshPublication();
      void fetchWebsiteMedia(websiteId).then(setMedia).catch(() => undefined);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) setError(cause.message);
      else notifyFailure(cause, "The draft could not be saved. Your edits are still here.", () => void save());
    }
    finally { setSaving(false); }
  };
  const publish = async () => {
    if (!canPublish || dirty || publishing) return;
    setPublishing(true); setPublishError(""); setError(""); setNotice("");
    try {
      const result = await publishWebsite(websiteId, revisionRef.current);
      setPublishOpen(false);
      if ("approvalRequired" in result) setNotice("Submitted for administrator approval. Visitors will see it once it is approved.");
      else setNotice(`Published. Visitors now see version ${result.versionNumber}.`);
      await refreshPublication();
    } catch (cause) { setPublishError(errorText(cause, "The website could not be published. Please try again.")); }
    finally { setPublishing(false); }
  };

  const resolve = useCallback((url: string) => { const id = mediaId(url); return id ? `/api/v1/websites/${encodeURIComponent(websiteId)}/media/${id}` : bundledRestaurantPhotoUrl(url); }, [websiteId]);
  const basePath = `/site/${record.slug}`;
  const isStore = familyOf(templateId) === "store";
  const buildContext = useMemo(() => contextBuilder(templateId, resolve, `/api/v1/websites/${encodeURIComponent(websiteId)}/media`, basePath, isStore ? { products: live.products, categories: live.categories } : undefined),
    [templateId, resolve, websiteId, basePath, isStore, live.products, live.categories]);
  const render = useMemo(() => viewRenderer(templateId, live), [templateId, live]);
  const publicUrl = getPublicWebsiteUrl(record.slug);
  const pending = publication?.approvalRequest?.status === "pending";
  const stateLabel = !publication ? "" : pending ? "Waiting for administrator approval to publish."
    : !publication.publishedVersionId ? "Not published yet. Save, then publish to put the website online."
    : publication.hasUnpublishedChanges || dirty ? `Version ${publication.versionNumber ?? ""} is live; newer changes are not published yet.`
    : `Live · version ${publication.versionNumber ?? ""}, everything is published.`;

  const host: CatalogHost = {
    context: "customer",
    backHref: customerRoute ? "/customer/dashboard" : `/admin/websites/${websiteId}`,
    backLabel: customerRoute ? "Dashboard" : "Website",
    heading: record.slug,
    canEdit,
    saving,
    dirty,
    error: error || undefined,
    notice: notice || (access && !canEdit ? "You can view this website but not change it." : undefined),
    onSave: () => void save(),
    saveLabel: "Save draft",
    publish: canPublish ? { available: !dirty && Boolean(publication) && !pending, publishing, onPublish: () => { setPublishError(""); setPublishOpen(true); }, stateLabel, liveUrl: publication?.publishedVersionId ? publicUrl : undefined } : undefined,
    media: {
      uploads: media.map((asset) => ({ url: asset.imageUrl, label: asset.originalFilename ?? "Uploaded image" })),
      resolve,
      ...(access?.freeDraft ? { maxUploadBytes: FREE_DRAFT_MEDIA_LIMITS.maxFileBytes } : {}),
      upload: canEdit ? async (file) => { const asset = await uploadWebsiteMedia(websiteId, file); setMedia((current) => [asset, ...current.filter((item) => item.id !== asset.id)]); return { url: asset.imageUrl, label: asset.originalFilename ?? file.name }; } : undefined,
    },
    siteAddress: publicUrl,
    overlays: publishOpen ? <ConfirmationDialog title="Publish this website?" description="You are about to publish the saved draft. Visitors will see the updated website." confirmLabel="Publish website" busy={publishing} error={publishError || undefined} onCancel={() => { if (!publishing) setPublishOpen(false); }} onConfirm={() => void publish()} /> : undefined,
  };
  return <CatalogStudio<AnyContent> skin={skin} content={content} update={update} host={host} renderView={render} renderer={renderer} buildContext={buildContext} basePath={basePath} title={titleOf(content)} />;
}

/** True when a saved website can open in the catalog studio: one of its templates, with content of that template's family. */
export function opensInCatalogStudio(templateId: string | null | undefined, content: unknown): templateId is CatalogTemplateId {
  if (!isCatalogStudioTemplate(templateId)) return false;
  try { prepare(content, templateId); return true; } catch { return false; }
}
