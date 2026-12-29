import { Check } from "lucide-react";
import type { GeneratedTemplate, HomepageContent } from "@habesha/contracts";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";
import { getTemplate } from "@/templates/registry";
import { createGeneratedTemplatePreviewContent } from "@/templates/templatePreview";

const templates = builtInTemplateCatalog.filter((template) => template.category === "cafe-bakery");
const TemplateRenderer = getTemplate("cafe", "3")?.renderer;

export function CafeDemoTemplateGrid({ selectedTemplateId, onSelect, generatedTemplates = [], selectedGeneratedTemplateId, onSelectGenerated, generatedLoading = false, generatedError, visibleBuiltInIds }: {
  selectedTemplateId: HomepageContent["demo"]["templateId"];
  onSelect: (templateId: HomepageContent["demo"]["templateId"]) => void;
  generatedTemplates?: GeneratedTemplate[];
  selectedGeneratedTemplateId?: string;
  onSelectGenerated?: (templateId: string) => void;
  generatedLoading?: boolean;
  generatedError?: string;
  visibleBuiltInIds?: ReadonlySet<string>;
}) {
  return <div aria-label="Choose a café demonstration template" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" role="group">
    {templates.map((template) => {
      if (visibleBuiltInIds && !visibleBuiltInIds.has(template.id)) return null;
      const selected = !selectedGeneratedTemplateId && selectedTemplateId === template.id;
      return <article className={`group relative min-w-0 overflow-hidden rounded-xl border bg-card text-left transition ${selected ? "border-ring bg-secondary ring-2 ring-ring/20" : "border-border hover:border-ring hover:shadow-sm"}`} data-template-id={template.id} key={template.id}>
        <div aria-hidden="true" className="relative h-[190px] overflow-hidden border-b border-border bg-muted" data-template-thumbnail={template.id}>
          <LiveTemplatePreview template={template} />
          <span className="absolute bottom-2 right-2 rounded-full border border-white/80 bg-card/90 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground shadow-sm">Live sample</span>
          {selected && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-foreground px-2 py-1 text-[10px] font-semibold text-card"><Check aria-hidden="true" size={12}/>Selected</span>}
        </div>
        <span className="flex min-h-[58px] items-center justify-between gap-2 px-3 py-2.5">
          <span className="min-w-0"><span className="block truncate text-sm font-semibold text-foreground">{template.displayName}</span><span className="mt-0.5 line-clamp-2 block text-[11px] leading-4 text-muted-foreground">{template.description}</span></span>
          {selected&&<Check aria-hidden="true" className="shrink-0 text-brass" size={18}/>}
        </span>
        <button aria-label={`Select ${template.displayName} template`} aria-pressed={selected} className="absolute inset-0 z-10 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => onSelect(template.id as HomepageContent["demo"]["templateId"])} type="button"><span className="sr-only">Select {template.displayName}</span></button>
      </article>;
    })}
    {generatedLoading && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" role="status">Loading visible generated designs…</p>}
    {generatedError && <p className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">Generated designs could not be loaded: {generatedError}</p>}
    {!generatedLoading && !generatedError && generatedTemplates.filter((entry) => entry.isVisible && entry.status !== "archived").length === 0 && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No visible generated designs are available for the demonstration.</p>}
    {generatedTemplates.filter((entry) => entry.isVisible && entry.status !== "archived").map((generated) => {
      const selected = selectedGeneratedTemplateId === generated.templateId;
      const preview = createGeneratedTemplatePreviewContent(generated.designConfig);
      return <article className={`group relative min-w-0 overflow-hidden rounded-xl border bg-card text-left transition ${selected ? "border-ring bg-secondary ring-2 ring-ring/20" : "border-border hover:border-ring hover:shadow-sm"}`} data-generated-template-id={generated.templateId} key={generated.templateId}>
        <div aria-hidden="true" className="relative h-[190px] overflow-hidden border-b border-border bg-muted" data-generated-template-thumbnail={generated.templateId}><div className="pointer-events-none absolute left-1/2 top-0 w-[1200px] origin-top" style={{ transform: "translateX(-50%) scale(.17)" }}>{TemplateRenderer && <TemplateRenderer content={preview} generatedDesignConfig={generated.designConfig} routePath={`/site/${preview.slug}`} viewportWidth={1200}/>}</div><span className="absolute bottom-2 right-2 rounded-full border border-white/80 bg-card/90 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground shadow-sm">{generated.status} demo</span>{selected && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-foreground px-2 py-1 text-[10px] font-semibold text-card"><Check aria-hidden="true" size={12}/>Selected</span>}</div>
        <span className="flex min-h-[58px] items-center justify-between gap-2 px-3 py-2.5"><span className="min-w-0"><span className="block truncate text-sm font-semibold text-foreground">{generated.displayName}</span><span className="mt-0.5 line-clamp-2 block text-[11px] leading-4 text-muted-foreground">{generated.description}</span></span>{selected && <Check aria-hidden="true" className="shrink-0 text-brass" size={18}/>}</span>
        <button aria-label={`Select ${generated.displayName} generated demonstration`} aria-pressed={selected} className="absolute inset-0 z-10 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" disabled={!onSelectGenerated} onClick={() => onSelectGenerated?.(generated.templateId)} type="button"><span className="sr-only">Select {generated.displayName} demonstration</span></button>
      </article>;
    })}
  </div>;
}
