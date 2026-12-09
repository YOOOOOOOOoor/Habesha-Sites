import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Eye, EyeOff, Pencil, Star } from "lucide-react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import {
  CafeWebsiteContentV3Schema,
  type CatalogTemplate,
  type GeneratedTemplate,
  type GeneratedTemplateDesignConfig,
} from "@habesha/contracts";
import { fetchTemplateDefaults } from "@/features/admin/templateDefaultsApi";
import { AdminTemplateDefaultsEditor } from "@/routes/AdminTemplateDefaultsEditor";
import { fetchAdminCafeTemplates } from "@/features/admin/generatedTemplateApi";
import { fetchAdminTemplateVisibility, updateTemplateFeatured, updateTemplateVisibility, type TemplateVisibility } from "@/features/admin/templateVisibilityApi";
import { ApiError as ClientApiError } from "@/lib/apiClient";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { TEMPLATE_PALETTE_PRESETS } from "@/templates/templatePalettePresets";
import "@/styles/adminTemplateLibrary.css";

const categoryLabels: Record<CatalogTemplate["category"], string> = {
  restaurant: "Restaurant",
  "cafe-bakery": "Café & Bakery",
  personal: "Personal",
  "furniture-interior": "Furniture & Interior",
  "business-services": "Business & Services",
  "e-commerce": "E-commerce",
};

type ThumbnailPalette = Pick<GeneratedTemplateDesignConfig["palette"], "primary" | "accent" | "background" | "surface" | "text" | "border">;

const cafePalettePreset: Record<string, string> = {
  "forest-cream": "forest-cream",
  "coffee-terracotta": "espresso-gold",
  "charcoal-gold": "modern-monochrome",
  "olive-sand": "olive-ivory",
  "burgundy-ivory": "burgundy-ivory",
  "ocean-stone": "forest-cream",
  "terracotta-linen": "terracotta-sand",
};

const cafeTemplateById = new Map(builtInTemplateCatalog.filter((entry) => entry.category === "cafe-bakery").map((entry) => [entry.id, entry]));
const restaurantTemplates = builtInTemplateCatalog.filter((entry) => entry.category === "restaurant");
const personalTemplates = builtInTemplateCatalog.filter((entry) => entry.category === "personal");
const ecommerceTemplates = builtInTemplateCatalog.filter((entry) => entry.category === "e-commerce");

function cafeThumbnailPalette(template: CatalogTemplate, savedDefaults?: unknown): ThumbnailPalette {
  const content = CafeWebsiteContentV3Schema.safeParse(savedDefaults ?? template.defaultContent);
  const paletteId = content.success ? content.data.presentation.palette : "forest-cream";
  const presetId = cafePalettePreset[paletteId] ?? "forest-cream";
  const preset = TEMPLATE_PALETTE_PRESETS.find((entry) => entry.id === presetId) ?? TEMPLATE_PALETTE_PRESETS[0]!;
  const brand = content.success ? content.data.presentation.brandColors : undefined;
  return {
    primary: brand?.primary ?? preset.palette.primary,
    accent: brand?.secondary ?? preset.palette.accent,
    background: brand?.background ?? preset.palette.background,
    surface: preset.palette.surface,
    text: brand?.text ?? preset.palette.text,
    border: preset.palette.border,
  };
}

function catalogThumbnailPalette(template: CatalogTemplate): ThumbnailPalette {
  if ("palette" in template.defaultDesign) return template.defaultDesign.palette;
  return cafeThumbnailPalette(template);
}

function TemplateManagementThumbnail({ name, category, palette }: { name: string; category: string; palette: ThumbnailPalette }) {
  const style = {
    "--management-thumb-primary": palette.primary,
    "--management-thumb-accent": palette.accent,
    "--management-thumb-background": palette.background,
    "--management-thumb-surface": palette.surface,
    "--management-thumb-text": palette.text,
    "--management-thumb-border": palette.border,
  } as CSSProperties;

  return <div aria-label={`${name} visual thumbnail`} className="admin-template-thumbnail" role="img" style={style}>
    <div className="admin-template-thumbnail__browser"><span /><span /><span /><i /></div>
    <div className="admin-template-thumbnail__site">
      <div className="admin-template-thumbnail__nav"><b>{name.slice(0, 1)}</b><i /><i /><i /><i /></div>
      <div className="admin-template-thumbnail__hero">
        <div><small>{category}</small><strong>{name}</strong><i /><i /><em>Explore</em></div>
        <span aria-hidden="true" />
      </div>
      <div className="admin-template-thumbnail__footer"><i /><i /><i /></div>
    </div>
  </div>;
}

function TemplateCardActions({ name, previewPath, editPath, visible, featured, featuredDisabled = false, busy, onVisibilityChange, onFeaturedChange }: {
  name: string;
  previewPath: string;
  editPath: string;
  visible: boolean;
  featured: boolean;
  featuredDisabled?: boolean;
  busy: boolean;
  onVisibilityChange(): void;
  onFeaturedChange(): void;
}) {
  return <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
    <Link aria-label={`Preview ${name}`} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover sm:text-sm" to={previewPath}><Eye aria-hidden="true" size={15} />Preview</Link>
    <Link aria-label={`Edit defaults for ${name}`} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-border px-2 text-xs font-semibold text-secondary-foreground hover:bg-muted sm:text-sm" to={editPath}><Pencil aria-hidden="true" size={14} />Edit defaults</Link>
    <button aria-label={`${visible ? "Hide" : "Show"} ${name}`} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-muted px-2 text-xs font-semibold text-secondary-foreground disabled:opacity-60 sm:text-sm" disabled={busy} onClick={onVisibilityChange} type="button">{visible ? <EyeOff aria-hidden="true" size={14} /> : <Eye aria-hidden="true" size={14} />}{visible ? "Hide" : "Show"}</button>
    <button aria-label={`${featured ? "Remove" : "Mark"} ${name} ${featured ? "from Featured" : "as Featured"}`} aria-pressed={featured} className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold disabled:opacity-50 sm:text-sm ${featured ? "border-amber-300 bg-amber-50 text-amber-900" : "border-border text-secondary-foreground hover:bg-muted"}`} disabled={busy || featuredDisabled} onClick={onFeaturedChange} title={featuredDisabled ? featured ? "Archived templates cannot appear in public hero previews. Remove Featured if desired." : "Archived templates cannot be featured for public hero previews." : visible ? "Featured templates may appear in the public homepage hero." : "This template is hidden. Its Featured setting is preserved, but it will not appear publicly until shown."} type="button"><Star aria-hidden="true" fill={featured ? "currentColor" : "none"} size={14}/>{featured ? "Featured" : "Feature"}</button>
  </div>;
}

function fetchAllGeneratedTemplates(): Promise<GeneratedTemplate[]> {
  return (async () => {
    const first = await fetchAdminCafeTemplates({ limit: 100, offset: 0 });
    const templates = [...first.templates];
    for (let offset = first.limit; offset < first.total; offset += first.limit) {
      const page = await fetchAdminCafeTemplates({ limit: first.limit, offset });
      templates.push(...page.templates);
    }
    return templates;
  })();
}

function GeneratedTemplateCard({ template, featured, busy, onVisibilityChange, onFeaturedChange }: { template: GeneratedTemplate; featured: boolean; busy: boolean; onVisibilityChange(): void; onFeaturedChange(): void }) {
  return <article data-generated-template-id={template.templateId} data-template-visible={template.isVisible} data-template-featured={featured} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
    <TemplateManagementThumbnail name={template.displayName} category={categoryLabels[template.category]} palette={template.designConfig.palette} />
    <div className="flex flex-1 flex-col p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-foreground">{template.displayName}</h3><p className="mt-1 line-clamp-2 text-sm leading-5 text-muted-foreground">{template.description}</p><p className="mt-2 text-xs font-medium text-muted-foreground">{categoryLabels[template.category]}</p></div><div className="flex shrink-0 flex-col items-end gap-1"><span className="rounded-full bg-muted px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{template.status}</span><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${template.isVisible ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200"}`}>{template.isVisible ? "Visible" : "Hidden"}</span></div></div>
      {template.status === "archived" && <p className="mt-3 text-xs text-amber-800">Archived templates are excluded from public hero previews.</p>}
      {!template.isVisible && template.status !== "archived" && <p className="mt-3 text-xs text-amber-800">Hidden templates do not appear in public hero previews. Featured is stored independently.</p>}
      <TemplateCardActions name={template.displayName} previewPath={templatePreviewPath({ category: template.category, id: template.templateId })} editPath={`/admin/template-defaults/${encodeURIComponent(template.templateId)}`} visible={template.isVisible} featured={featured} featuredDisabled={template.status === "archived" && !featured} busy={busy} onVisibilityChange={onVisibilityChange} onFeaturedChange={onFeaturedChange} />
    </div>
  </article>;
}

function BuiltInTemplateCard({ template, visible, featured = false, isDefault = false, palette, busy, onVisibilityChange, onFeaturedChange = () => undefined }: {
  template: CatalogTemplate;
  visible: boolean;
  featured?: boolean;
  isDefault?: boolean;
  palette: ThumbnailPalette;
  busy: boolean;
  onVisibilityChange(): void;
  onFeaturedChange?(): void;
}) {
  return <article key={template.id} data-template-id={template.id} data-template-visible={visible} data-template-featured={featured} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
    <TemplateManagementThumbnail name={template.displayName} category={categoryLabels[template.category]} palette={palette}/>
    <div className="flex flex-1 flex-col p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-foreground">{template.displayName}</h3><p className="mt-1 line-clamp-2 text-sm leading-5 text-muted-foreground">{template.description}</p><p className="mt-2 text-xs font-medium text-muted-foreground">{categoryLabels[template.category]}</p></div><div className="flex shrink-0 flex-col items-end gap-1">{isDefault && <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">Platform default</span>}<span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${visible ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200"}`}>{visible ? "Visible" : "Hidden"}</span></div></div>
      {!visible && <p className="mt-3 text-xs text-amber-800">Hidden templates do not appear in public hero previews. Featured is stored independently.</p>}
      <TemplateCardActions name={template.displayName} previewPath={templatePreviewPath(template)} editPath={`/admin/template-defaults/${encodeURIComponent(template.id)}`} visible={visible} featured={featured} busy={busy} onVisibilityChange={onVisibilityChange} onFeaturedChange={onFeaturedChange}/>
    </div>
  </article>;
}

export function AdminTemplatesPage() {
  const [categoryFilter, setCategoryFilter] = useState<CatalogTemplate["category"] | "all">("all");
  const [defaults, setDefaults] = useState<{ templateId: string; content: unknown }[]>([]);
  const [defaultsError, setDefaultsError] = useState<string>();
  const [defaultsLoading, setDefaultsLoading] = useState(true);
  const [generatedTemplates, setGeneratedTemplates] = useState<GeneratedTemplate[]>([]);
  const [generatedLoading, setGeneratedLoading] = useState(true);
  const [generatedError, setGeneratedError] = useState<string>();
  const [generatedOffset, setGeneratedOffset] = useState(0);
  const [generatedRefresh, setGeneratedRefresh] = useState(0);
  const [visibilityBusyId, setVisibilityBusyId] = useState<string>();
  const [visibilityError, setVisibilityError] = useState<string>();
  const [visibilityLoading, setVisibilityLoading] = useState(true);
  const [templateVisibility, setTemplateVisibility] = useState<TemplateVisibility[]>([]);
  const defaultById = useMemo(() => new Map(defaults.map((entry) => [entry.templateId, entry.content])), [defaults]);

  useEffect(() => {
    let current = true;
    void fetchTemplateDefaults().then((items) => { if (current) setDefaults(items); })
      .catch((error: unknown) => { if (current) setDefaultsError(error instanceof Error ? error.message : "Saved template defaults could not be loaded."); })
      .finally(() => { if (current) setDefaultsLoading(false); });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    void fetchAdminTemplateVisibility().then(setTemplateVisibility).catch((error: unknown) => setVisibilityError(error instanceof Error ? error.message : "Template visibility could not be loaded.")).finally(() => setVisibilityLoading(false));
  }, []);

  useEffect(() => {
    let current = true;
    setGeneratedLoading(true);
    void (async () => {
      const allTemplates = await fetchAllGeneratedTemplates();
      if (!current) return;
      setGeneratedTemplates(allTemplates);
      setGeneratedError(undefined);
    })().catch((error: unknown) => {
      if (current) setGeneratedError(error instanceof Error ? error.message : "Saved generated templates could not be loaded.");
    }).finally(() => { if (current) setGeneratedLoading(false); });
    return () => { current = false; };
  }, [generatedRefresh]);

  const visibilityById = new Map(templateVisibility.map((entry) => [entry.templateId, entry.isVisible]));
  const featuredById = new Map(templateVisibility.map((entry) => [entry.templateId, entry.isFeatured]));
  const featuredCount = templateVisibility.filter((entry) => entry.isFeatured).length;
  const cafeTemplates = Array.from(cafeTemplateById.values());
  const visibleCafeTemplates = cafeTemplates.filter((template) => visibilityById.get(template.id) ?? true);
  const hiddenCafeTemplates = cafeTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const visibleRestaurantTemplates = restaurantTemplates.filter((template) => visibilityById.get(template.id) ?? true);
  const hiddenRestaurantTemplates = restaurantTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const visiblePersonalTemplates = personalTemplates.filter((template) => visibilityById.get(template.id) ?? true);
  const hiddenPersonalTemplates = personalTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const visibleEcommerceTemplates = ecommerceTemplates.filter((template) => visibilityById.get(template.id) ?? true);
  const hiddenEcommerceTemplates = ecommerceTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const visibleGeneratedTemplates = generatedTemplates.filter((template) => template.isVisible);
  const hiddenGeneratedTemplates = generatedTemplates.filter((template) => !template.isVisible);
  const hiddenTemplateCount = hiddenCafeTemplates.length + hiddenRestaurantTemplates.length + hiddenPersonalTemplates.length + hiddenEcommerceTemplates.length + hiddenGeneratedTemplates.length;
  const generatedPage = visibleGeneratedTemplates.slice(generatedOffset, generatedOffset + 12);
  const showCafe = categoryFilter === "all" || categoryFilter === "cafe-bakery";
  const showRestaurant = categoryFilter === "all" || categoryFilter === "restaurant";
  const showPersonal = categoryFilter === "all" || categoryFilter === "personal";
  const showEcommerce = categoryFilter === "all" || categoryFilter === "e-commerce";
  const showGenerated = showCafe;
  const comingSoonCategories = ([ ["furniture-interior", "Furniture & Interior"], ["business-services", "Business & Services"] ] as const);
  const categoryFilters = ([
    ["all", "All", visibleCafeTemplates.length + visibleRestaurantTemplates.length + visiblePersonalTemplates.length + visibleEcommerceTemplates.length + visibleGeneratedTemplates.length],
    ["restaurant", "Restaurant", visibleRestaurantTemplates.length],
    ["cafe-bakery", "Café & Bakery", visibleCafeTemplates.length + visibleGeneratedTemplates.length],
    ["personal", "Personal", visiblePersonalTemplates.length],
    ["e-commerce", "E-commerce", visibleEcommerceTemplates.length],
    ["furniture-interior", "Furniture & Interior", 0],
    ["business-services", "Business & Services", 0],
  ] as const);
  const changeVisibility = (templateId: string, visible: boolean) => {
    setVisibilityError(undefined);
    setVisibilityBusyId(templateId);
    void updateTemplateVisibility(templateId, visible).then((updated) => {
      setTemplateVisibility((current) => [...current.filter((entry) => entry.templateId !== templateId), updated]);
      if (templateId.startsWith("generated-")) {
        setGeneratedTemplates((current) => current.map((entry) => entry.templateId === templateId ? { ...entry, isVisible: visible } : entry));
        setGeneratedOffset(0);
      }
    }).catch((error: unknown) => setVisibilityError(error instanceof Error ? error.message : "Template visibility could not be updated.")).finally(() => setVisibilityBusyId(undefined));
  };
  const changeFeatured = (templateId: string, featured: boolean) => {
    if (visibilityLoading) return;
    if (featured && !featuredById.get(templateId) && featuredCount >= 3) {
      toast.warning("You can feature a maximum of 3 templates.");
      return;
    }
    if (!featured && featuredById.get(templateId) && featuredCount <= 1) {
      toast.warning("You must have at least 1 Featured template.");
      return;
    }
    setVisibilityError(undefined);
    setVisibilityBusyId(templateId);
    void updateTemplateFeatured(templateId, featured).then((updated) => {
      setTemplateVisibility((current) => [...current.filter((entry) => entry.templateId !== templateId), updated]);
    }).catch((error: unknown) => {
      if (error instanceof ClientApiError && (error.code === "FEATURED_TEMPLATE_LIMIT_REACHED" || error.code === "FEATURED_TEMPLATE_MINIMUM_REQUIRED")) toast.warning(error.message);
      else setVisibilityError(error instanceof Error ? error.message : "Template Featured state could not be updated.");
    }).finally(() => setVisibilityBusyId(undefined));
  };

  return <div className="admin-template-library mx-auto max-w-[1380px] space-y-7">
    <header className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
      <div><p className="text-sm font-semibold text-primary">Website design</p><h1 className="mt-1 text-3xl font-semibold tracking-[-0.04em] text-foreground">Template Library</h1><p className="mt-2 text-xs font-semibold text-muted-foreground" role="status">{visibilityLoading ? "Loading Featured count…" : `${featuredCount} of 3 Featured templates`}</p></div>
      <Link to="/admin/templates/hidden" className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted"><EyeOff aria-hidden="true" size={15} />Hidden Templates <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{visibilityLoading || generatedLoading || visibilityError || generatedError ? "…" : hiddenTemplateCount}</span></Link>
    </header>

    {defaultsLoading && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground" role="status">Loading saved template defaults…</p>}
    {defaultsError && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="alert">Saved defaults could not be loaded. Showing catalog thumbnails until defaults are available. {defaultsError}</p>}
    {visibilityError && <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">{visibilityError}</p>}

    <nav aria-label="Template categories" className="flex gap-2 overflow-x-auto rounded-xl border border-border bg-card p-2">
      {categoryFilters.map(([id, label, count]) => <button key={id} aria-pressed={categoryFilter === id} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ${categoryFilter === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`} onClick={() => setCategoryFilter(id)} type="button">{label}<span className={`rounded-full px-2 py-0.5 text-xs ${categoryFilter === id ? "bg-primary-foreground/15 text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{count}</span></button>)}
    </nav>

    {showCafe && <section aria-labelledby="cafe-templates-title" className="space-y-4">
      <header><p className="text-sm font-semibold text-primary">Café & Bakery · Available</p><h2 id="cafe-templates-title" className="text-2xl font-semibold">Café & Bakery templates</h2></header>
      <p className="text-xs text-muted-foreground">{visibleCafeTemplates.length} visible designs</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{visibleCafeTemplates.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible featured={featuredById.get(template.id) ?? false} palette={cafeThumbnailPalette(template, defaultById.get(template.id) ?? CafeWebsiteContentV3Schema.parse(template.defaultContent))} isDefault={template.id === "modern-editorial"} busy={visibilityBusyId !== undefined} onVisibilityChange={() => changeVisibility(template.id, false)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))}/>)}</div>
    </section>}

    {showRestaurant && <section aria-labelledby="restaurant-templates-title" className="space-y-4">
      <header><p className="text-sm font-semibold text-primary">Restaurant · Available</p><h2 id="restaurant-templates-title" className="text-2xl font-semibold">Restaurant templates</h2></header>
      <p className="text-xs text-muted-foreground">{visibleRestaurantTemplates.length} visible designs</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{visibleRestaurantTemplates.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible featured={featuredById.get(template.id) ?? false} palette={catalogThumbnailPalette(template)} busy={visibilityBusyId !== undefined} onVisibilityChange={() => changeVisibility(template.id, false)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))}/>)}</div>
    </section>}

    {showPersonal && <section aria-labelledby="personal-templates-title" className="space-y-4">
      <header><p className="text-sm font-semibold text-primary">Personal · Available</p><h2 id="personal-templates-title" className="text-2xl font-semibold">Personal templates</h2></header>
      <p className="text-xs text-muted-foreground">{visiblePersonalTemplates.length} visible designs</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{visiblePersonalTemplates.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible featured={featuredById.get(template.id) ?? false} palette={catalogThumbnailPalette(template)} busy={visibilityBusyId !== undefined} onVisibilityChange={() => changeVisibility(template.id, false)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))}/>)}</div>
    </section>}
    {showEcommerce && <section aria-label="E-commerce templates" className="space-y-4"><header><p className="text-sm font-semibold text-primary">E-commerce · Available</p><h2 className="text-2xl font-semibold">E-commerce template</h2><p className="text-sm text-muted-foreground">One reusable storefront design.</p></header><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{visibleEcommerceTemplates.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible featured={featuredById.get(template.id) ?? false} palette={catalogThumbnailPalette(template)} busy={visibilityBusyId !== undefined} onVisibilityChange={() => changeVisibility(template.id, false)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))}/>)}</div></section>}

    {(categoryFilter === "all" || comingSoonCategories.some(([id]) => id === categoryFilter)) && <section aria-label="Coming soon categories" className={`grid gap-3 ${categoryFilter === "all" ? "sm:grid-cols-3" : "max-w-xl"}`}>{comingSoonCategories.filter(([id]) => categoryFilter === "all" || categoryFilter === id).map(([id, name]) => <article key={id} aria-disabled="true" className="rounded-xl border border-dashed border-border bg-card p-5"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-foreground">{name}</h2><span className="rounded-full bg-muted px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Coming soon</span></div><p className="mt-3 text-sm text-muted-foreground">Templates for this category are not available yet.</p></article>)}</section>}

    {showGenerated && <section aria-labelledby="generated-templates-title" className="space-y-4 border-t border-border pt-6" data-generated-templates-library>
      <header><p className="text-sm font-semibold text-primary">Generated Templates / Saved designs</p><h2 id="generated-templates-title" className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-foreground">Generated Templates</h2><p className="mt-1 text-sm text-muted-foreground">Manage saved designs, edit draft defaults, and control whether each template may be offered for selection.</p></header>
      {generatedLoading && <p role="status" className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">Loading generated templates…</p>}
      {generatedError && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">{generatedError}<button type="button" className="ml-2 font-semibold underline" onClick={() => setGeneratedRefresh((value) => value + 1)}>Retry</button></div>}
      {!generatedLoading && !generatedError && visibleGeneratedTemplates.length === 0 && <p className="rounded-xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">{generatedTemplates.length === 0 ? "No generated templates have been saved yet." : "All saved generated templates are hidden. Visit Hidden Templates to show one again."}</p>}
      {visibleGeneratedTemplates.length > 0 && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{generatedPage.map((template) => <GeneratedTemplateCard key={template.templateId} template={template} featured={featuredById.get(template.templateId) ?? false} busy={visibilityBusyId !== undefined} onVisibilityChange={() => changeVisibility(template.templateId, !template.isVisible)} onFeaturedChange={() => changeFeatured(template.templateId, !(featuredById.get(template.templateId) ?? false))} />)}</div>}
      {!generatedLoading && !generatedError && visibleGeneratedTemplates.length > 12 && <div className="flex items-center justify-between rounded-xl border border-[#e1e8df] bg-card px-4 py-3 text-sm"><span className="text-muted-foreground">Showing {generatedOffset + 1}–{Math.min(generatedOffset + 12, visibleGeneratedTemplates.length)} of {visibleGeneratedTemplates.length}</span><div className="flex gap-2"><button type="button" disabled={generatedOffset === 0} onClick={() => setGeneratedOffset((value) => Math.max(0, value - 12))} className="rounded-lg border px-3 py-2 disabled:opacity-50">Previous</button><button type="button" disabled={generatedOffset + 12 >= visibleGeneratedTemplates.length} onClick={() => setGeneratedOffset((value) => value + 12)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Next</button></div></div>}
    </section>}
  </div>;
}

export function AdminHiddenTemplatesPage() {
  const [defaults, setDefaults] = useState<{ templateId: string; content: unknown }[]>([]);
  const [templates, setTemplates] = useState<GeneratedTemplate[]>([]);
  const [visibility, setVisibility] = useState<TemplateVisibility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [busyId, setBusyId] = useState<string>();
  const defaultById = useMemo(() => new Map(defaults.map((entry) => [entry.templateId, entry.content])), [defaults]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    void Promise.all([fetchTemplateDefaults().catch(() => []), fetchAllGeneratedTemplates(), fetchAdminTemplateVisibility()]).then(([savedDefaults, generated, templateVisibility]) => {
      if (!current) return;
      setDefaults(savedDefaults);
      setTemplates(generated);
      setVisibility(templateVisibility);
      setError(undefined);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : "Hidden templates could not be loaded.");
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [retry]);

  const visibilityById = new Map(visibility.map((entry) => [entry.templateId, entry.isVisible]));
  const featuredById = new Map(visibility.map((entry) => [entry.templateId, entry.isFeatured]));
  const featuredCount = visibility.filter((entry) => entry.isFeatured).length;
  const hiddenCafe = Array.from(cafeTemplateById.values()).filter((template) => !(visibilityById.get(template.id) ?? true));
  const hiddenRestaurants = restaurantTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const hiddenPersonal = personalTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const hiddenEcommerce = ecommerceTemplates.filter((template) => !(visibilityById.get(template.id) ?? true));
  const hiddenGenerated = templates.filter((template) => !template.isVisible);
  const hiddenCount = hiddenCafe.length + hiddenRestaurants.length + hiddenPersonal.length + hiddenEcommerce.length + hiddenGenerated.length;

  const showTemplate = (templateId: string) => {
    setError(undefined);
    setBusyId(templateId);
    void updateTemplateVisibility(templateId, true).then((updated) => {
      setVisibility((current) => [...current.filter((entry) => entry.templateId !== templateId), updated]);
      if (templateId.startsWith("generated-")) setTemplates((current) => current.map((template) => template.templateId === templateId ? { ...template, isVisible: true } : template));
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Template visibility could not be updated."))
      .finally(() => setBusyId(undefined));
  };
  const changeFeatured = (templateId: string, featured: boolean) => {
    if (loading) return;
    if (featured && !featuredById.get(templateId) && featuredCount >= 3) {
      toast.warning("You can feature a maximum of 3 templates.");
      return;
    }
    if (!featured && featuredById.get(templateId) && featuredCount <= 1) {
      toast.warning("You must have at least 1 Featured template.");
      return;
    }
    setError(undefined);
    setBusyId(templateId);
    void updateTemplateFeatured(templateId, featured).then((updated) => {
      setVisibility((current) => [...current.filter((entry) => entry.templateId !== templateId), updated]);
    }).catch((cause: unknown) => {
      if (cause instanceof ClientApiError && (cause.code === "FEATURED_TEMPLATE_LIMIT_REACHED" || cause.code === "FEATURED_TEMPLATE_MINIMUM_REQUIRED")) toast.warning(cause.message);
      else setError(cause instanceof Error ? cause.message : "Template Featured state could not be updated.");
    })
      .finally(() => setBusyId(undefined));
  };

  return <div className="mx-auto max-w-[1380px] space-y-8">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold text-primary">Website Design</p><h1 className="mt-1 text-3xl font-semibold tracking-[-0.04em] text-foreground">Hidden Templates</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Hidden designs are not offered for new website assignments. Show a template to return it to the visible library.</p></div><Link className="inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted" to="/admin/templates">Back to Template Library</Link></header>
    {!loading && !error && <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground"><span>{hiddenCount} hidden {hiddenCount === 1 ? "template" : "templates"}</span><span role="status">{featuredCount} of 3 Featured templates</span></div>}
    {loading && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground" role="status">Loading hidden templates…</p>}
    {error && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="alert">{error}<button className="ml-2 font-semibold underline" onClick={() => setRetry((value) => value + 1)} type="button">Retry</button></div>}
    {!loading && !error && hiddenCount === 0 && <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center"><h2 className="font-semibold text-foreground">No hidden templates</h2><p className="mt-2 text-sm text-muted-foreground">All templates are currently visible in the library.</p><Link className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover" to="/admin/templates">Return to Template Library</Link></div>}
    {!loading && !error && hiddenCount > 0 && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {hiddenCafe.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible={false} featured={featuredById.get(template.id) ?? false} isDefault={template.id === "modern-editorial"} palette={cafeThumbnailPalette(template, defaultById.get(template.id))} busy={busyId !== undefined} onVisibilityChange={() => showTemplate(template.id)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))} />)}
      {hiddenRestaurants.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible={false} featured={featuredById.get(template.id) ?? false} palette={catalogThumbnailPalette(template)} busy={busyId !== undefined} onVisibilityChange={() => showTemplate(template.id)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))} />)}
      {hiddenPersonal.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible={false} featured={featuredById.get(template.id) ?? false} palette={catalogThumbnailPalette(template)} busy={busyId !== undefined} onVisibilityChange={() => showTemplate(template.id)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))} />)}
      {hiddenEcommerce.map((template) => <BuiltInTemplateCard key={template.id} template={template} visible={false} featured={featuredById.get(template.id) ?? false} palette={catalogThumbnailPalette(template)} busy={busyId !== undefined} onVisibilityChange={() => showTemplate(template.id)} onFeaturedChange={() => changeFeatured(template.id, !(featuredById.get(template.id) ?? false))} />)}
      {hiddenGenerated.map((template) => <GeneratedTemplateCard key={template.templateId} template={template} featured={featuredById.get(template.templateId) ?? false} busy={busyId !== undefined} onVisibilityChange={() => showTemplate(template.templateId)} onFeaturedChange={() => changeFeatured(template.templateId, !(featuredById.get(template.templateId) ?? false))} />)}
    </div>}
  </div>;
}

export function AdminTemplateDefaultsPage() {
  const { templateId } = useParams();
  return <AdminTemplateDefaultsEditor templateId={templateId ?? ""} />;
}
