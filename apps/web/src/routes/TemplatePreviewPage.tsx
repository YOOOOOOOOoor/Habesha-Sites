import { Component, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ErrorInfo, type MouseEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Coffee, Eye, Palette, SwatchBook } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import {
  CafeWebsiteContentV3Schema,
  CatalogTemplateSchema,
  GeneratedTemplateDesignConfigSchema,
  GeneratedTemplateIdSchema,
  SharedTemplateDesignConfigSchema,
  SharedWebsiteContentV1Schema,
  PersonalWebsiteContentV1Schema,
  type CafeWebsiteContentV3,
  type CatalogTemplate,
  type PublicGeneratedTemplatePreview,
  type SharedWebsiteContentV1,
  type PersonalWebsiteContentV1,
  type TemplateCategory,
} from "@habesha/contracts";
import { hasPublicTemplatePreview, publicRendererRegistry, type PublicRendererContext } from "@/templates/rendererRegistry";
import { createGeneratedTemplatePreviewContent } from "@/templates/templatePreview";
import { fetchPublicGeneratedTemplatePreview, fetchPublicGeneratedTemplatePreviews, fetchPublicVisibleGalleryTemplates } from "@/features/marketing/publicTemplateCatalog";
import { publicPreviewTemplate, resolvePublicGalleryTemplate, templatePreviewPath } from "@/templates/templatePreviewCatalog";
import { TEMPLATE_PALETTE_PRESETS } from "@/templates/templatePalettePresets";
import "@/styles/templateGallery.css";

type PreviewContent = CafeWebsiteContentV3 | SharedWebsiteContentV1 | PersonalWebsiteContentV1;
type PreviewContentState = { templateId: string; content: PreviewContent };
const urbanPreviewPalettes = [
  { id: "urban-midnight-market", name: "Midnight Market", palette: { primary: "#18352C", accent: "#E8AE36", background: "#E9E1CE", surface: "#F7F1E4", text: "#1B2721", mutedText: "#566056", border: "#C9BFA9" } },
  { id: "urban-brick-and-cream", name: "Brick & Cream", palette: { primary: "#873F2D", accent: "#E6AE49", background: "#F1E4D0", surface: "#FBF5EA", text: "#2B211C", mutedText: "#68574A", border: "#D7C3A9" } },
  { id: "urban-blue-hour", name: "Blue Hour", palette: { primary: "#1D4053", accent: "#E9A34F", background: "#E4E9E7", surface: "#F7FAF8", text: "#1B272B", mutedText: "#56666A", border: "#C4D0D0" } },
  { id: "urban-electric-garden", name: "Electric Garden", palette: { primary: "#31543D", accent: "#D6E45B", background: "#E8E9D7", surface: "#F7F8EB", text: "#202A21", mutedText: "#59634E", border: "#C9CEB3" } },
] as const;
type PreviewPaletteId = "original" | typeof TEMPLATE_PALETTE_PRESETS[number]["id"] | typeof urbanPreviewPalettes[number]["id"];
type PreviewStyle = CSSProperties & Record<`--preview-${string}`, string>;

function previewPalettes(template: CatalogTemplate) {
  return template.id === "cafe-urban" ? urbanPreviewPalettes : TEMPLATE_PALETTE_PRESETS;
}

function findPreviewPalette(template: CatalogTemplate, id: PreviewPaletteId) {
  return previewPalettes(template).find((entry) => entry.id === id);
}

const categoryLabels: Record<TemplateCategory, string> = {
  restaurant: "Restaurant",
  "cafe-bakery": "Cafe & Bakery",
  personal: "Personal",
  "furniture-interior": "Furniture & Interior",
  "business-services": "Business & Services",
  "e-commerce": "E-commerce",
};

const cafePaletteIds: Record<string, CafeWebsiteContentV3["presentation"]["palette"]> = {
  "forest-cream": "forest-cream",
  "espresso-gold": "coffee-terracotta",
  "terracotta-sand": "terracotta-linen",
  "modern-monochrome": "charcoal-gold",
  "olive-ivory": "olive-sand",
  "burgundy-ivory": "burgundy-ivory",
};

function previewSiteSlug(template: CatalogTemplate): string {
  return `template-preview-${template.id}`;
}

function createDefaultPreviewContent(template: CatalogTemplate): PreviewContent {
  const previewTemplate = publicPreviewTemplate(template);
  if (previewTemplate.contentCompatibility.family === "cafe") {
    const savedContent = CafeWebsiteContentV3Schema.safeParse(previewTemplate.defaultContent);
    const generatedDesign = GeneratedTemplateDesignConfigSchema.safeParse(previewTemplate.defaultDesign);
    const content = savedContent.success
      ? savedContent.data
      : generatedDesign.success
        ? createGeneratedTemplatePreviewContent(generatedDesign.data)
        : CafeWebsiteContentV3Schema.parse(previewTemplate.defaultContent);
    content.slug = previewSiteSlug(previewTemplate);
    return content;
  }
  return previewTemplate.contentCompatibility.family === "personal"
    ? PersonalWebsiteContentV1Schema.parse(previewTemplate.defaultContent)
    : SharedWebsiteContentV1Schema.parse(previewTemplate.defaultContent);
}

function applyCafePalette(contentValue: PreviewContent, template: CatalogTemplate, paletteId: PreviewPaletteId): CafeWebsiteContentV3 {
  const content = CafeWebsiteContentV3Schema.parse(contentValue);
  const previewTemplate = publicPreviewTemplate(template);
  const defaults = CafeWebsiteContentV3Schema.parse(previewTemplate.defaultContent);
  content.slug = previewSiteSlug(previewTemplate);
  if (paletteId === "original") {
    content.presentation.palette = defaults.presentation.palette;
    if (defaults.presentation.brandColors) content.presentation.brandColors = { ...defaults.presentation.brandColors };
    else delete content.presentation.brandColors;
    return content;
  }
  const preset = findPreviewPalette(previewTemplate, paletteId);
  if (!preset) return content;
  const palette = preset.palette as { primary: string; secondary?: string; accent?: string; background: string; text: string };
  content.presentation.palette = preset.id in cafePaletteIds
    ? cafePaletteIds[preset.id as keyof typeof cafePaletteIds]!
    : defaults.presentation.palette;
  content.presentation.brandColors = {
    primary: palette.primary,
    secondary: template.id === "cafe-urban" ? palette.accent! : palette.secondary!,
    background: palette.background,
    text: palette.text,
  };
  return content;
}

function sharedPreviewDesign(template: CatalogTemplate, paletteId: PreviewPaletteId) {
  const design = SharedTemplateDesignConfigSchema.parse(template.defaultDesign);
  if (paletteId === "original") return design;
  const preset = TEMPLATE_PALETTE_PRESETS.find((entry) => entry.id === paletteId);
  if (!preset) return design;
  return {
    ...design,
    palette: {
      primary: preset.palette.primary,
      accent: preset.palette.accent,
      background: preset.palette.background,
      surface: preset.palette.surface,
      text: preset.palette.text,
      mutedText: preset.palette.mutedText,
      border: preset.palette.border,
    },
  };
}

function generatedCatalogTemplate(template: PublicGeneratedTemplatePreview): CatalogTemplate {
  const sections = [...new Set(template.compatibility.supportedSections.flatMap((section) => {
    if (section === "home") return ["hero" as const];
    if (section === "custom") return [];
    return [section as "menu" | "about" | "gallery" | "contact" | "faq"];
  }))];
  return CatalogTemplateSchema.parse({
    id: template.templateId,
    category: "cafe-bakery",
    displayName: template.displayName,
    description: template.description,
    source: { kind: "generated", generatedTemplateId: template.templateId },
    rendererKey: "cafe-legacy",
    contentCompatibility: { family: "cafe", version: "3" },
    defaultContent: template.contentConfig ?? createGeneratedTemplatePreviewContent(template.designConfig),
    defaultDesign: template.designConfig,
    capabilities: { modules: ["menu", "products"], sections },
  });
}

function cafePreviewDesign(template: CatalogTemplate, paletteId: PreviewPaletteId) {
  const generated = GeneratedTemplateDesignConfigSchema.safeParse(template.defaultDesign);
  if (!generated.success) return template.defaultDesign;
  if (paletteId === "original") return generated.data;
  const preset = TEMPLATE_PALETTE_PRESETS.find((entry) => entry.id === paletteId);
  return preset ? { ...generated.data, palette: preset.palette } : generated.data;
}

function templateSupportsPath(template: CatalogTemplate, path: string): boolean {
  const section = path === "/" ? "hero"
    : path.startsWith("/menu") ? "menu"
      : path.startsWith("/about") ? "about"
        : path.startsWith("/gallery") ? "gallery"
          : path.startsWith("/contact") ? "contact"
            : path.startsWith("/team") ? "team"
              : path.startsWith("/faq") ? "faq"
                : path.startsWith("/products") ? "products"
                  : undefined;
  const supportedSections: readonly string[] = template.capabilities.sections;
  return section !== undefined && supportedSections.includes(section);
}

function previewPathSuffix(template: CatalogTemplate | undefined, path: string): string {
  if (!template) return "/";
  const base = `/site/${previewSiteSlug(template)}`;
  const pathname = new URL(path, "https://preview.invalid").pathname;
  const suffix = pathname.startsWith(base) ? pathname.slice(base.length) || "/" : pathname;
  return templateSupportsPath(template, suffix) ? suffix : "/";
}

class TemplatePreviewErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep route failures visible to visitors instead of allowing the app root to disappear.
  }

  render() {
    if (this.state.error) {
      return <div className="template-gallery marketing-home template-preview-not-found">
        <Link className="template-preview-back" to="/templates"><ArrowLeft aria-hidden="true" size={16} /> Back to the template gallery</Link>
        <main><span aria-hidden="true">!</span><p>Template preview</p><h1>This preview could not be displayed.</h1><p>{this.state.error.message || "The selected template renderer encountered an error."}</p><Link className="template-gallery-card__action" to="/templates">Explore available templates <ArrowRight aria-hidden="true" size={16} /></Link></main>
      </div>;
    }
    return this.props.children;
  }
}

function TemplatePreviewToolbar({
  template,
  templates,
  paletteId,
  onTemplateChange,
  onPaletteChange,
  showPalette = true,
  onGetTemplate,
}: {
  template: CatalogTemplate;
  templates: readonly CatalogTemplate[];
  paletteId: PreviewPaletteId;
  onTemplateChange: (template: CatalogTemplate) => void;
  onPaletteChange: (paletteId: PreviewPaletteId) => void;
  showPalette?: boolean;
  onGetTemplate: () => void;
}) {
  const closePopover = (event: MouseEvent<HTMLButtonElement>) => event.currentTarget.closest("details")?.removeAttribute("open");
  return <nav className="template-preview-toolbar" aria-label="Template preview actions">
    <details className="template-preview-toolbar__popover">
      <summary aria-label="Switch template"><SwatchBook aria-hidden="true" size={17} /><span>Switch Template</span></summary>
      <div className="template-preview-toolbar__menu template-preview-toolbar__templates">
        <p>Choose a template</p>
        {templates.map((entry) => <button aria-current={entry.id === template.id ? "true" : undefined} key={entry.id} onClick={(event) => { onTemplateChange(entry); closePopover(event); }} type="button">
          <span><strong>{entry.displayName}</strong><small>{categoryLabels[entry.category]}</small></span>
          {entry.id === template.id && <Check aria-hidden="true" size={16} />}
        </button>)}
      </div>
    </details>
    {showPalette && <details className="template-preview-toolbar__popover">
      <summary aria-label="Choose color palette"><Palette aria-hidden="true" size={17} /><span>Color Palette</span></summary>
      <div className="template-preview-toolbar__menu template-preview-toolbar__palettes">
        <p>Temporary color palette</p>
        <button aria-pressed={paletteId === "original"} onClick={(event) => { onPaletteChange("original"); closePopover(event); }} type="button">
          <span className="template-preview-palette-option__dots template-preview-palette-option__dots--original" aria-hidden="true"><i /><i /><i /><i /></span><span>Original</span>{paletteId === "original" && <Check aria-hidden="true" size={15} />}
        </button>
        {previewPalettes(template).map((preset) => <button aria-pressed={paletteId === preset.id} key={preset.id} onClick={(event) => { onPaletteChange(preset.id); closePopover(event); }} type="button">
          <span className="template-preview-palette-option__dots" aria-hidden="true">{[preset.palette.primary, preset.palette.accent, preset.palette.background, preset.palette.text].map((color) => <i key={color} style={{ backgroundColor: color }} />)}</span><span>{preset.name}</span>{paletteId === preset.id && <Check aria-hidden="true" size={15} />}
        </button>)}
      </div>
    </details>}
    <button className="template-preview-toolbar__get" onClick={onGetTemplate} type="button"><span>Get This Template</span><ArrowRight aria-hidden="true" size={16} /></button>
  </nav>;
}

export function TemplatePreviewPage() {
  return <TemplatePreviewErrorBoundary><TemplatePreviewPageContent /></TemplatePreviewErrorBoundary>;
}

function TemplatePreviewPageContent() {
  const { category, slug } = useParams();
  const navigate = useNavigate();
  const requestedBuiltInTemplate = resolvePublicGalleryTemplate(category, slug);
  const [publicBuiltInTemplates, setPublicBuiltInTemplates] = useState<CatalogTemplate[]>([]);
  const [publicBuiltInsLoading, setPublicBuiltInsLoading] = useState(true);
  const [publicBuiltInsError, setPublicBuiltInsError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicVisibleGalleryTemplates(controller.signal)
      .then(setPublicBuiltInTemplates)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setPublicBuiltInsError(error instanceof Error ? error.message : "Template availability could not be checked.");
      })
      .finally(() => { if (!controller.signal.aborted) setPublicBuiltInsLoading(false); });
    return () => controller.abort();
  }, []);
  const builtInRouteTemplate = requestedBuiltInTemplate && publicBuiltInTemplates.find((template) =>
    template.id === requestedBuiltInTemplate.id && hasPublicTemplatePreview(template.rendererKey),
  );
  const generatedId = !requestedBuiltInTemplate && category === "cafe-bakery" && GeneratedTemplateIdSchema.safeParse(slug).success ? slug : undefined;
  const [generatedTemplate, setGeneratedTemplate] = useState<PublicGeneratedTemplatePreview>();
  const [generatedTemplateOptions, setGeneratedTemplateOptions] = useState<PublicGeneratedTemplatePreview[]>([]);
  const [generatedLoading, setGeneratedLoading] = useState(Boolean(generatedId));
  const [generatedError, setGeneratedError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicGeneratedTemplatePreviews(controller.signal)
      .then((templates) => setGeneratedTemplateOptions(templates))
      .catch(() => { if (!controller.signal.aborted) setGeneratedTemplateOptions([]); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!generatedId) {
      setGeneratedTemplate(undefined);
      setGeneratedLoading(false);
      setGeneratedError(undefined);
      return;
    }
    let active = true;
    setGeneratedLoading(true);
    setGeneratedError(undefined);
    void fetchPublicGeneratedTemplatePreview(generatedId).then((selected) => {
      if (!active) return;
      if (selected.templateId !== generatedId || selected.category !== "cafe-bakery") throw new Error("This generated design is not a Cafe & Bakery template.");
      setGeneratedTemplate(selected);
    }).catch((error: unknown) => {
      if (active) setGeneratedError(error instanceof Error ? error.message : "The generated template could not be loaded.");
    }).finally(() => { if (active) setGeneratedLoading(false); });
    return () => { active = false; };
  }, [generatedId]);
  const generatedRouteTemplate = useMemo(() => generatedId !== undefined && generatedTemplate?.templateId === generatedId ? generatedCatalogTemplate(generatedTemplate) : undefined, [generatedId, generatedTemplate]);
  const routeTemplate = builtInRouteTemplate ?? generatedRouteTemplate;
  const switchTemplates = useMemo(() => {
    const generated = generatedTemplateOptions.filter((entry) => entry.templateId !== routeTemplate?.id).map(generatedCatalogTemplate);
    return [...publicBuiltInTemplates, ...generated, ...(routeTemplate?.source.kind === "generated" ? [routeTemplate] : [])]
      .filter((template) => template.category === routeTemplate?.category);
  }, [generatedTemplateOptions, publicBuiltInTemplates, routeTemplate]);
  const activeTemplateRef = useRef<CatalogTemplate | undefined>(routeTemplate);
  const [previewState, setPreviewState] = useState<PreviewContentState | undefined>(() => routeTemplate
    ? { templateId: routeTemplate.id, content: createDefaultPreviewContent(routeTemplate) }
    : undefined);
  // URL navigation and React state updates can commit in separate renders. Never pass
  // content from the previous template family to the renderer selected by the new URL.
  const previewContent = routeTemplate
    ? previewState?.templateId === routeTemplate.id
      ? previewState.content
      : createDefaultPreviewContent(routeTemplate)
    : undefined;
  const [paletteId, setPaletteId] = useState<PreviewPaletteId>("original");
  const [sitePath, setSitePath] = useState(() => routeTemplate ? `/site/${previewSiteSlug(routeTemplate)}` : "/");

  const applyTemplate = useCallback((target: CatalogTemplate, updateRoute: boolean) => {
    const current = activeTemplateRef.current;
    const targetPaletteId = paletteId !== "original" && !previewPalettes(target).some((entry) => entry.id === paletteId) ? "original" : paletteId;
    if (targetPaletteId !== paletteId) setPaletteId(targetPaletteId);
    const suffix = previewPathSuffix(current, sitePath);
    activeTemplateRef.current = target;
    // Public template previews always start from this template's own defaults.
    // The only state carried across a template switch is the temporary palette choice.
    const next = createDefaultPreviewContent(target);
    const content = target.contentCompatibility.family === "cafe" && targetPaletteId !== "original"
      ? applyCafePalette(next, target, targetPaletteId)
      : next;
    setPreviewState({ templateId: target.id, content });
    setSitePath(`/site/${previewSiteSlug(target)}${templateSupportsPath(target, suffix) ? suffix === "/" ? "" : suffix : ""}`);
    if (updateRoute) navigate(templatePreviewPath(target));
  }, [navigate, paletteId, sitePath]);

  useEffect(() => {
    if (routeTemplate && activeTemplateRef.current?.id !== routeTemplate.id) applyTemplate(routeTemplate, false);
  }, [applyTemplate, routeTemplate]);

  const activeTemplate = routeTemplate;
  const Renderer = activeTemplate ? publicRendererRegistry[activeTemplate.rendererKey] : undefined;
  const designConfiguration = useMemo(() => activeTemplate && activeTemplate.contentCompatibility.family !== "cafe"
    ? sharedPreviewDesign(activeTemplate, paletteId)
    : activeTemplate ? cafePreviewDesign(activeTemplate, paletteId) : undefined, [activeTemplate, paletteId]);

  const rendererContext = useMemo<PublicRendererContext | undefined>(() => {
    if (!activeTemplate || !previewContent) return undefined;
    return {
      template: activeTemplate,
      content: previewContent,
      designConfiguration,
      mode: "preview",
      media: {
        ...(activeTemplate.source.kind === "generated" ? { basePath: `/api/v1/public/generated-templates/previews/${encodeURIComponent(activeTemplate.id)}/media` } : {}),
        resolve: (source) => typeof source === "string" ? source : source.url,
      },
      navigation: {
        path: sitePath,
        navigate(path) {
          const url = new URL(path, "https://preview.invalid");
          const basePath = `/site/${previewSiteSlug(activeTemplate)}`;
          const pathname = url.pathname.startsWith(basePath) ? url.pathname : `${basePath}${url.pathname === "/" ? "" : url.pathname}`;
          const suffix = pathname.startsWith(basePath) ? pathname.slice(basePath.length) || "/" : "/";
          setSitePath(`${basePath}${templateSupportsPath(activeTemplate, suffix) ? suffix === "/" ? "" : suffix : ""}${url.search}${url.hash}`);
        },
      },
      actions: {},
    };
  }, [activeTemplate, designConfiguration, previewContent, sitePath]);

  const changePalette = (next: PreviewPaletteId) => {
    setPaletteId(next);
    if (activeTemplate?.contentCompatibility.family === "cafe") {
      const defaults = createDefaultPreviewContent(activeTemplate);
      setPreviewState({ templateId: activeTemplate.id, content: applyCafePalette(defaults, activeTemplate, next) });
    }
  };

  const getThisTemplate = () => {
    if (!activeTemplate) return;
    navigate("/customer/register", {
      state: { templateSelection: { category: activeTemplate.category, catalogTemplateId: activeTemplate.id } },
    });
  };

  if ((requestedBuiltInTemplate && publicBuiltInsLoading) || (generatedLoading && !builtInRouteTemplate)) {
    return <div className="template-gallery marketing-home template-preview-loading" role="status" aria-live="polite" aria-busy="true"><main><div className="template-preview-loading__copy"><p>Template preview</p><h1>Fetching templates…</h1></div><div aria-hidden="true" className="template-preview-loading__skeleton"><div className="template-preview-loading__hero"><div className="template-preview-loading__text"><span className="template-preview-loading__line template-preview-loading__line--eyebrow"/><span className="template-preview-loading__line template-preview-loading__line--title"/><span className="template-preview-loading__line template-preview-loading__line--title template-preview-loading__line--title-short"/><span className="template-preview-loading__line template-preview-loading__line--body"/><span className="template-preview-loading__line template-preview-loading__line--body template-preview-loading__line--body-short"/><span className="template-preview-loading__button"/></div><div className="template-preview-loading__image"/></div><div className="template-preview-loading__details"><span/><span/><span/></div></div></main></div>;
  }

  if (!activeTemplate || !Renderer || !rendererContext) {
    return <div className="template-gallery marketing-home template-preview-not-found">
      <Link className="template-preview-back" to="/templates"><ArrowLeft aria-hidden="true" size={16} /> Back to the template gallery</Link>
      <main><span aria-hidden="true">✳</span><p>Template preview</p><h1>This design isn’t available.</h1><p>{publicBuiltInsError ?? generatedError ?? "That category and template combination could not be found in the public catalog or is not publicly available."}</p><Link className="template-gallery-card__action" to="/templates">Explore available templates <ArrowRight aria-hidden="true" size={16} /></Link></main>
    </div>;
  }

  const previewPalette = activeTemplate.category === "restaurant"
    ? sharedPreviewDesign(activeTemplate, paletteId).palette
    : undefined;
  const previewStyle: PreviewStyle | undefined = previewPalette ? {
    "--preview-restaurant-ink": previewPalette.text,
    "--preview-restaurant-muted": previewPalette.mutedText,
    "--preview-restaurant-paper": previewPalette.background,
    "--preview-restaurant-panel": previewPalette.surface,
    "--preview-restaurant-accent": previewPalette.accent,
    "--preview-restaurant-rule": previewPalette.border,
  } : undefined;

  return <div className="template-gallery marketing-home template-preview-page">
    <header className="template-preview-site-header">
      <Link className="template-gallery-brand" to="/templates"><span className="template-gallery-brand__icon"><Coffee aria-hidden="true" size={18} /></span><span>Habesha Sites</span></Link>
      <Link className="template-preview-back" to="/templates"><ArrowLeft aria-hidden="true" size={15} /> All templates</Link>
    </header>
    <TemplatePreviewToolbar template={activeTemplate} templates={switchTemplates} paletteId={paletteId} onTemplateChange={(target) => applyTemplate(target, true)} onPaletteChange={changePalette} showPalette={activeTemplate.category !== "e-commerce"} onGetTemplate={getThisTemplate} />
    <div className={`template-preview-renderer${activeTemplate.category === "restaurant" ? " template-preview-renderer--restaurant" : ""}`} style={previewStyle}>
      <Renderer context={rendererContext} />
    </div>
  </div>;
}
