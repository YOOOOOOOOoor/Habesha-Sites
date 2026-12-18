import { Component, type ErrorInfo, type ReactNode } from "react";
import { GeneratedTemplateDesignConfigSchema, type GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { createGeneratedTemplatePreviewContent } from "@/templates/templatePreview";
import { getTemplate } from "@/templates/registry";

const Renderer = getTemplate("cafe", "3")?.renderer;

function PreviewUnavailable({ name }: { name: string }) {
  return <div className="absolute inset-0 grid place-items-center bg-muted px-4 text-center text-xs font-medium text-muted-foreground" role="img" aria-label={`${name} preview unavailable`}><span>Preview unavailable</span></div>;
}

class PreviewErrorBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* A thumbnail failure must not hide the saved template card. */ }
  render() { return this.state.failed ? <PreviewUnavailable name={this.props.name}/> : this.props.children; }
}

export function GeneratedTemplateThumbnail({ templateId, displayName, designConfig, isVisible = true, heightClass = "h-[214px]", scale = 0.31 }: { templateId: string; displayName: string; designConfig: unknown; isVisible?: boolean; heightClass?: string; scale?: number }) {
  const parsed = GeneratedTemplateDesignConfigSchema.safeParse(designConfig);
  return <div aria-label={`${displayName} design preview`} className={`relative ${heightClass} overflow-hidden border-b border-border bg-muted`} data-generated-template-thumbnail={templateId} data-template-visible={isVisible}>
    {parsed.success && Renderer ? <PreviewErrorBoundary key={`${templateId}-${JSON.stringify(parsed.data)}`} name={displayName}>
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-0 w-[1200px] origin-top" style={{ transform: `translateX(-50%) scale(${scale})` }}>
        <Renderer content={createGeneratedTemplatePreviewContent(parsed.data)} generatedDesignConfig={parsed.data} routePath="/site/template-modern-editorial" viewportWidth={1200}/>
      </div>
    </PreviewErrorBoundary> : <PreviewUnavailable name={displayName}/>}
    <span className="absolute bottom-3 right-3 rounded-full border border-white/80 bg-white/90 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground shadow-raised">Generated design preview</span>
  </div>;
}
