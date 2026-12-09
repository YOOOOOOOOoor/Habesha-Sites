import {
  createInitialCafeTemplateDefaults,
  type CafeWebsiteContentV3,
} from "@habesha/contracts";
import type { CafePresentationTemplateDefinition } from "./registry";
import { GeneratedTemplateDesignConfigSchema, type GeneratedTemplateDesignConfig } from "@habesha/contracts";

/** Stable valid configuration for generated-template previews and UI tests. */
export const GENERATED_TEMPLATE_PREVIEW_CONFIG: GeneratedTemplateDesignConfig = GeneratedTemplateDesignConfigSchema.parse({
  palette: { primary: "#176b4e", secondary: "#79532f", background: "#fbfaf6", surface: "#ffffff", text: "#202923", mutedText: "#68746b", accent: "#8c602f", border: "#e4e6dc" },
  typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" },
  globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
  header: { alignment: "left", surface: "solid", navigationStyle: "links" },
  hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "none" },
  menu: { presentation: "cards", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
  about: { layout: "split", imagePosition: "left", textAlignment: "left" },
  gallery: { presentation: "grid", columns: 3, imageShape: "landscape" },
  contact: { layout: "split", alignment: "left", mapAction: "button" },
  footer: { presentation: "columns", divider: "solid" },
  cards: { style: "soft", radius: "rounded" },
  responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "image-first", mobileMenuColumns: 1 },
});

export function createTemplatePreviewContent(template: CafePresentationTemplateDefinition): CafeWebsiteContentV3 {
  return createInitialCafeTemplateDefaults(template.id);
}

/** Creates the ordinary v3 sample content used to preview an in-memory generated design. */
export function createGeneratedTemplatePreviewContent(config: GeneratedTemplateDesignConfig): CafeWebsiteContentV3 {
  // Touch the config type at this boundary; styling is passed separately to the renderer.
  void config;
  return createInitialCafeTemplateDefaults("modern-editorial");
}
