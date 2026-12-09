import { useEffect, useMemo, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { CafeWebsiteContentV3Schema, createInitialCafeTemplateDefaults, createInitialWebsiteTemplateContent, type GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { CafePreviewFrame } from "@/templates/cafe/CafePreviewFrame";
import { previewDevicePresets } from "@/templates/cafe/previewScale";
import { fetchDemoTemplate, type DemoTemplateId, type HomepageDemoSettings } from "@/features/marketing/homepageApi";
import { BuiltInCafeRendererAdapter } from "@/templates/cafe/BuiltInCafeRendererAdapter";

type MarketingPreviewDevice = "desktop" | "mobile";

export function resolveCafeDemoRendererSelection(selection: HomepageDemoSettings) {
  return {
    templateId: selection.templateId,
    generatedTemplateId: selection.generatedTemplateId,
    generatedDesignConfig: selection.designConfig,
  };
}

export function MarketingCafeDemo({ templateId: forcedTemplateId, generatedTemplateId: forcedGeneratedTemplateId, generatedDesignConfig: forcedGeneratedDesignConfig }: { templateId?: DemoTemplateId; generatedTemplateId?: string; generatedDesignConfig?: GeneratedTemplateDesignConfig } = {}) {
  const [device, setDevice] = useState<MarketingPreviewDevice>("desktop");
  const [templateId, setTemplateId] = useState<DemoTemplateId>(forcedTemplateId ?? "modern-editorial");
  const [generatedTemplateId, setGeneratedTemplateId] = useState<string | undefined>(forcedGeneratedTemplateId);
  const [generatedDesignConfig, setGeneratedDesignConfig] = useState<GeneratedTemplateDesignConfig | undefined>(forcedGeneratedDesignConfig);
  const [publicSelectionLoaded, setPublicSelectionLoaded] = useState(false);
  const [publicSelectionError, setPublicSelectionError] = useState(false);
  useEffect(() => {
    if (forcedGeneratedDesignConfig) { setGeneratedTemplateId(forcedGeneratedTemplateId); setGeneratedDesignConfig(forcedGeneratedDesignConfig); if (forcedTemplateId) setTemplateId(forcedTemplateId); return; }
    const controller = new AbortController();
    if (!forcedTemplateId) {
      setPublicSelectionLoaded(false);
      setPublicSelectionError(false);
      void fetchDemoTemplate(controller.signal).then((value) => {
        if (controller.signal.aborted) return;
        const selected = resolveCafeDemoRendererSelection(value);
        setTemplateId(selected.templateId);
        setGeneratedTemplateId(selected.generatedTemplateId);
        setGeneratedDesignConfig(selected.generatedDesignConfig);
        setPublicSelectionLoaded(true);
      }).catch(() => { if (!controller.signal.aborted) { setPublicSelectionError(true); setPublicSelectionLoaded(true); } });
      return () => controller.abort();
    }
    setTemplateId(forcedTemplateId); setGeneratedTemplateId(undefined); setGeneratedDesignConfig(undefined);
    return () => controller.abort();
  }, [forcedTemplateId, forcedGeneratedTemplateId, forcedGeneratedDesignConfig]);
  const content = useMemo(() => {
    if (templateId !== "modern-editorial") return CafeWebsiteContentV3Schema.parse(createInitialCafeTemplateDefaults(templateId));
    const initial = createInitialWebsiteTemplateContent("cafe", "3", {
      slug: "sample-cafe",
      businessName: "Sample Café",
      description: "Demonstration content showing how a café website can look.",
    });
    const parsed = CafeWebsiteContentV3Schema.parse(initial.content);
    parsed.presentation.design = templateId;
    return parsed;
  }, [templateId]);
  const basePath = `/site/${content.slug}`;
  const [routePath, setRoutePath] = useState(basePath);
  useEffect(() => setRoutePath(basePath), [basePath]);
  if (!forcedTemplateId && !publicSelectionLoaded) return <div className="grid min-h-72 place-items-center rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground" role="status">Loading the selected café demonstration…</div>;
  if (!forcedTemplateId && publicSelectionError) return <div className="grid min-h-72 place-items-center rounded-2xl border border-rose-200 bg-white p-6 text-center text-sm text-rose-800" role="alert">The selected café demonstration could not be loaded. Please refresh to try again.</div>;
  const Renderer = BuiltInCafeRendererAdapter;
  const preset = previewDevicePresets[device];

  return <div className="mx-auto min-w-0 max-w-[520px] overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
    <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3"><div className="flex items-center gap-2" aria-hidden="true"><span className="size-2.5 rounded-full bg-[#dca39b]" /><span className="size-2.5 rounded-full bg-[#e2c980]" /><span className="size-2.5 rounded-full bg-secondary-foreground/50" /></div><span className="truncate text-xs font-medium text-secondary-foreground">Live café template demonstration</span><span className="hidden text-[10px] text-muted-foreground sm:inline">Sample content · not a customer site</span></div>
    <div className="bg-[#f5f4ee] p-3 sm:p-4">
      <div className="mx-auto flex w-fit max-w-full items-center gap-1 rounded-lg border border-border bg-card p-1" role="group" aria-label="Preview device">
        {(["desktop", "mobile"] as const).map((kind) => {
          const Icon = kind === "desktop" ? Monitor : Smartphone;
          const label = kind === "desktop" ? "PC" : "Phone";
          return <button key={kind} aria-pressed={device === kind} className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${device === kind ? "bg-primary text-primary-foreground" : "text-secondary-foreground hover:bg-muted hover:text-foreground"}`} onClick={() => setDevice(kind)} type="button"><Icon aria-hidden="true" size={15} />{label}</button>;
        })}
      </div>
      <div className="mt-3">
        <CafePreviewFrame animated content={content} renderer={Renderer} generatedDesignConfig={generatedTemplateId ? generatedDesignConfig : undefined} routePath={routePath} basePath={basePath} width={preset.width} viewportHeight={preset.height} label={`${device} café template preview`} onNavigate={setRoutePath} />
      </div>
    </div>
    <p className="border-t border-border bg-card px-4 py-3 text-xs text-muted-foreground">This is the platform’s real café template rendered with sample content. No customer website or testimonial is implied.</p>
  </div>;
}
