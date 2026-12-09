import { CafeWebsiteContentV3Schema, type CafeWebsiteAnyContent, type GeneratedTemplateDesignConfig } from "@habesha/contracts";
import type { ComponentType, ReactNode } from "react";
import { builtInTemplateCatalog } from "../catalog";
import { getTemplate } from "../registry";
import { resolvePublicRenderer, type PublicRendererContext } from "../rendererRegistry";

type Props = { content: CafeWebsiteAnyContent; mediaBasePath?: string; routePath?: string; onNavigate?: (path: string) => void; viewportWidth?: number; previewWindow?: Window; fetchRatings?: boolean; publicReviews?: ReactNode; previewReviews?: ReactNode; platformBrandingEnabled?: boolean; generatedDesignConfig?: GeneratedTemplateDesignConfig };

/** Dispatches new built-ins through their independent layouts while retaining legacy café renderers. */
export function BuiltInCafeRendererAdapter(props: Props) {
  const parsed = CafeWebsiteContentV3Schema.safeParse(props.content);
  const selectedId = parsed.success ? parsed.data.presentation.design : undefined;
  const template = builtInTemplateCatalog.find((entry) => entry.id === selectedId && entry.rendererKey !== "cafe-legacy");
  if (template && parsed.success) {
    const Renderer = resolvePublicRenderer(template.rendererKey);
    const context: PublicRendererContext = {
      template,
      content: parsed.data,
      designConfiguration: template.defaultDesign,
      mode: "preview",
      media: { basePath: props.mediaBasePath, resolve: (source) => {
        const url = typeof source === "string" ? source : source.url;
        return url.startsWith("/media/") && props.mediaBasePath ? `${props.mediaBasePath}${url.slice("/media".length)}` : url;
      } },
      navigation: { path: props.routePath ?? "/", navigate: props.onNavigate ?? (() => undefined) },
      actions: { platformBrandingEnabled: props.platformBrandingEnabled, publicReviews: props.publicReviews },
    };
    return <Renderer context={context} />;
  }
  const legacy = getTemplate("cafe", props.content.templateVersion);
  if (!legacy) return null;
  const LegacyRenderer = legacy.renderer as ComponentType<Props>;
  return <LegacyRenderer {...props} />;
}
