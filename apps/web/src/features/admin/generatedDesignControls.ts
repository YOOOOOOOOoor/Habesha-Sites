import { GeneratedTemplateDesignControlsSchema, GeneratedTemplateDesignControlsShapeSchema, isGeneratedPaletteReadable, normalizeGeneratedTemplateDesignConfig, type GeneratedTemplateDesignConfig, type GeneratedTemplateDesignControls } from "@habesha/contracts";
import { GENERATED_TEMPLATE_PREVIEW_CONFIG } from "@/templates/templatePreview";
import { TEMPLATE_PALETTE_PRESETS } from "@/templates/templatePalettePresets";

export const GENERATED_PALETTE_PRESETS = TEMPLATE_PALETTE_PRESETS;

export const GENERATED_TYPOGRAPHY_OPTIONS = [
  { id: "refined-heritage", name: "Elegant serif", display: "Cormorant Garamond", body: "DM Sans" },
  { id: "modern-geometric", name: "Modern sans-serif", display: "Plus Jakarta Sans", body: "Manrope" },
  { id: "classic-bistro", name: "Classic", display: "Playfair Display", body: "DM Sans" },
  { id: "editorial-serif", name: "Contemporary editorial", display: "Fraunces", body: "Plus Jakarta Sans" },
] as const;

export const GENERATED_VISUAL_STYLES = [
  { id: "minimal", name: "Minimal" },
  { id: "bold", name: "Modern" },
  { id: "cinematic", name: "Luxury" },
  { id: "heritage", name: "Traditional" },
  { id: "editorial", name: "Editorial" },
] as const;

export const GENERATED_MENU_PRESENTATIONS = [
  { id: "editorial", name: "Editorial menu", detail: "Open, typographic entries with refined price alignment." },
  { id: "image-card", name: "Image-card menu", detail: "Photo-led cards when item images are available." },
  { id: "minimal-list", name: "Minimal list", detail: "Compact text rows with subtle dividers." },
  { id: "categorized", name: "Categorized menu", detail: "Distinct category groups with browsable category tabs." },
] as const;

export function defaultGeneratedDesignControls(): GeneratedTemplateDesignControls {
  const config = GENERATED_TEMPLATE_PREVIEW_CONFIG;
  return GeneratedTemplateDesignControlsSchema.parse({ palette: config.palette, typography: config.typography, globalStyle: config.globalStyle, menu: { ...config.menu, presentation: "editorial" }, cards: config.cards });
}

export function generatedDesignControlsFromConfig(config: GeneratedTemplateDesignConfig): GeneratedTemplateDesignControls {
  const normalized = normalizeGeneratedTemplateDesignConfig(config);
  return GeneratedTemplateDesignControlsShapeSchema.parse({ palette: normalized.palette, typography: normalized.typography, globalStyle: normalized.globalStyle, menu: normalized.menu, cards: normalized.cards });
}

export function applyGeneratedDesignControls(config: GeneratedTemplateDesignConfig, controls: GeneratedTemplateDesignControls): GeneratedTemplateDesignConfig {
  const normalized = normalizeGeneratedTemplateDesignConfig(config);
  return { ...normalized, palette: controls.palette, typography: controls.typography, globalStyle: controls.globalStyle, cards: controls.cards, menu: controls.menu };
}

export function isSafeGeneratedHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/iu.test(value);
}

export { isGeneratedPaletteReadable };
