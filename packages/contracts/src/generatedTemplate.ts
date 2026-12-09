import { z } from "zod";
import { CafeWebsiteContentV3Schema } from "./cafeTemplate.js";

/** Bump when the declarative generated-design contract changes incompatibly. */
export const GENERATED_TEMPLATE_CONFIG_SCHEMA_VERSION = 1 as const;

export const GeneratedTemplateIdSchema = z.string()
  .trim()
  .min(12)
  .max(80)
  .regex(/^generated-[a-z0-9]+(?:-[a-z0-9]+)*$/u, "Generated template IDs must use the generated- namespace and lowercase slug format.");
export type GeneratedTemplateId = z.infer<typeof GeneratedTemplateIdSchema>;

export const GeneratedTemplateMenuPresentationSchema = z.enum(["editorial", "image-card", "minimal-list", "categorized", "list", "cards"]);
export const CURRENT_GENERATED_MENU_PRESENTATIONS = ["editorial", "image-card", "minimal-list", "categorized"] as const;

const HexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/iu, "Use a six-digit hexadecimal color.");
const PlainDescriptionSchema = z.string().trim().min(1).max(500)
  .refine((value) => !/[<>]/u.test(value), "Markup is not allowed in template descriptions.")
  .refine((value) => !/javascript\s*:/iu.test(value), "Executable references are not allowed in template descriptions.");
export const GeneratedTemplateDisplayNameSchema = z.string().trim().min(1).max(100)
  .refine((value) => !/[<>]/u.test(value), "Markup is not allowed in template names.");

/**
 * Pure data interpreted by approved renderer components. Keep this schema
 * strict: it intentionally has no HTML, URL, source-code, or component fields.
 */
export const GeneratedTemplateDesignConfigSchema = z.object({
  palette: z.object({
    primary: HexColorSchema,
    secondary: HexColorSchema,
    background: HexColorSchema,
    surface: HexColorSchema,
    text: HexColorSchema,
    mutedText: HexColorSchema,
    accent: HexColorSchema,
    border: HexColorSchema,
  }).strict(),
  typography: z.object({
    preset: z.enum(["editorial-serif", "classic-bistro", "modern-geometric", "refined-heritage"]),
    scale: z.enum(["compact", "balanced", "expressive"]),
    headingWeight: z.enum(["regular", "medium", "bold"]),
  }).strict(),
  globalStyle: z.object({
    mode: z.enum(["light", "dark"]),
    tone: z.enum(["editorial", "minimal", "bold", "warm", "heritage", "cinematic"]),
    density: z.enum(["compact", "balanced", "spacious"]),
    sectionSpacing: z.enum(["compact", "comfortable", "spacious"]),
    contentWidth: z.enum(["narrow", "standard", "wide"]),
  }).strict(),
  header: z.object({
    alignment: z.enum(["left", "centered"]),
    surface: z.enum(["transparent", "solid", "contrasting"]),
    navigationStyle: z.enum(["links", "underline", "pills"]),
  }).strict(),
  hero: z.object({
    layout: z.enum(["split", "backdrop", "centered"]),
    imagePosition: z.enum(["left", "right", "background", "none"]),
    textAlignment: z.enum(["left", "center"]),
    overlay: z.enum(["none", "soft", "strong"]),
  }).strict(),
  menu: z.object({
    /** `list` and `cards` are accepted only to read configurations saved before the menu-system update. */
    presentation: GeneratedTemplateMenuPresentationSchema,
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    priceAlignment: z.enum(["inline", "trailing"]),
    imagePlacement: z.enum(["top", "left"]),
    categoryNavigation: z.enum(["tabs", "headings"]),
  }).strict(),
  about: z.object({
    layout: z.enum(["split", "contained", "image-banner"]),
    imagePosition: z.enum(["left", "right"]),
    textAlignment: z.enum(["left", "center"]),
  }).strict(),
  gallery: z.object({
    presentation: z.enum(["grid", "featured", "strip"]),
    columns: z.union([z.literal(2), z.literal(3), z.literal(4)]),
    imageShape: z.enum(["square", "landscape", "portrait"]),
  }).strict(),
  contact: z.object({
    layout: z.enum(["split", "card", "inline"]),
    alignment: z.enum(["left", "center"]),
    mapAction: z.enum(["text-link", "button"]),
  }).strict(),
  footer: z.object({
    presentation: z.enum(["minimal", "centered", "columns"]),
    divider: z.enum(["none", "solid", "ornamental"]),
  }).strict(),
  cards: z.object({
    style: z.enum(["flat", "bordered", "soft", "elevated"]),
    radius: z.enum(["sharp", "subtle", "rounded", "soft"]),
  }).strict(),
  responsive: z.object({
    breakpoint: z.enum(["compact", "standard", "wide"]),
    mobileNavigation: z.enum(["drawer", "stacked"]),
    mobileHeroOrder: z.enum(["image-first", "content-first"]),
    mobileMenuColumns: z.literal(1),
  }).strict(),
}).strict();
export type GeneratedTemplateDesignConfig = z.infer<typeof GeneratedTemplateDesignConfigSchema>;

/** The structured Gemini response required when creating a new generated template. */
export const GeneratedTemplateGenerationResponseSchema = z.object({
  displayName: GeneratedTemplateDisplayNameSchema,
  description: PlainDescriptionSchema,
  designConfig: GeneratedTemplateDesignConfigSchema,
}).strict();
export type GeneratedTemplateGenerationResponse = z.infer<typeof GeneratedTemplateGenerationResponseSchema>;

function colorLuminance(hex: string): number {
  const values = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255).map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return values[0]! * 0.2126 + values[1]! * 0.7152 + values[2]! * 0.0722;
}

export function generatedColorContrastRatio(first: string, second: string): number {
  const values = [colorLuminance(first), colorLuminance(second)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

export function isGeneratedPaletteReadable(palette: z.infer<typeof GeneratedTemplateDesignConfigSchema.shape.palette>): boolean {
  const foregrounds = [palette.text, palette.mutedText, palette.primary, palette.secondary];
  return foregrounds.every((color) => generatedColorContrastRatio(color, palette.background) >= 4.5 && generatedColorContrastRatio(color, palette.surface) >= 4.5)
    && generatedColorContrastRatio(palette.surface, palette.primary) >= 4.5
    && generatedColorContrastRatio(palette.surface, palette.accent) >= 4.5;
}

export const GeneratedTemplateDesignControlsShapeSchema = z.object({
  palette: GeneratedTemplateDesignConfigSchema.shape.palette,
  typography: GeneratedTemplateDesignConfigSchema.shape.typography,
  globalStyle: GeneratedTemplateDesignConfigSchema.shape.globalStyle,
  menu: z.object({
    presentation: z.enum(CURRENT_GENERATED_MENU_PRESENTATIONS),
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    priceAlignment: z.enum(["inline", "trailing"]),
    imagePlacement: z.enum(["top", "left"]),
    categoryNavigation: z.enum(["tabs", "headings"]),
  }).strict(),
  cards: GeneratedTemplateDesignConfigSchema.shape.cards,
}).strict();
export const GeneratedTemplateDesignControlsSchema = GeneratedTemplateDesignControlsShapeSchema.superRefine((controls, context) => {
  if (!isGeneratedPaletteReadable(controls.palette)) context.addIssue({ code: "custom", path: ["palette"], message: "Adjust these colors to keep text and controls readable at WCAG AA contrast." });
});
export type GeneratedTemplateDesignControls = z.infer<typeof GeneratedTemplateDesignControlsSchema>;

/** Convert the two original menu choices into their richer v1-compatible layouts. */
export function normalizeGeneratedTemplateDesignConfig(input: unknown): GeneratedTemplateDesignConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) return GeneratedTemplateDesignConfigSchema.parse(input);
  const config = input as Record<string, unknown>;
  const rawMenu = config.menu && typeof config.menu === "object" && !Array.isArray(config.menu) ? config.menu as Record<string, unknown> : {};
  const presentation = rawMenu.presentation === "cards" ? "image-card" : rawMenu.presentation === "list" ? "minimal-list" : rawMenu.presentation;
  return GeneratedTemplateDesignConfigSchema.parse({
    ...config,
    menu: {
      ...rawMenu,
      presentation,
      imagePlacement: rawMenu.imagePlacement ?? "top",
      categoryNavigation: rawMenu.categoryNavigation ?? "tabs",
    },
  });
}

export const GeneratedTemplateSupportedSectionSchema = z.enum([
  "home", "menu", "about", "gallery", "contact", "faq", "custom",
]);

const GeneratedTemplateCompatibilitySchema = z.object({
  templateId: z.literal("cafe"),
  templateVersion: z.literal("3"),
  /** Must include every section the existing v3 editor can create or edit. */
  supportedSections: z.array(GeneratedTemplateSupportedSectionSchema).length(7)
    .refine((sections) => new Set(sections).size === 7, "All seven supported editor section types must be listed once."),
}).strict();

export const GeneratedTemplateGenerationMetadataSchema = z.object({
  provider: z.literal("gemini"),
  model: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9._-]+$/u),
  compatibilityInstructionsVersion: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9._-]+$/u),
  promptSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  generatedAt: z.iso.datetime(),
}).strict();
export type GeneratedTemplateGenerationMetadata = z.infer<typeof GeneratedTemplateGenerationMetadataSchema>;

export const GeneratedTemplateTokenUsageSchema = z.object({
  reportedTokens: z.number().int().nonnegative().nullable(),
  reportedCalls: z.number().int().nonnegative(),
  status: z.enum(["complete", "partial", "unavailable"]),
}).strict();
export type GeneratedTemplateTokenUsage = z.infer<typeof GeneratedTemplateTokenUsageSchema>;

export const GeneratedTemplateModelUsageSchema = z.object({
  provider: z.literal("gemini"),
  modelId: z.string().min(1),
  retired: z.boolean(),
  successfulGenerations: z.number().int().nonnegative(),
  failedGenerations: z.number().int().nonnegative(),
  totalProviderCalls: z.number().int().nonnegative(),
  successfulProviderCalls: z.number().int().nonnegative(),
  failedProviderCalls: z.number().int().nonnegative(),
  inputTokens: GeneratedTemplateTokenUsageSchema,
  outputTokens: GeneratedTemplateTokenUsageSchema,
  thinkingTokens: GeneratedTemplateTokenUsageSchema,
  totalTokens: GeneratedTemplateTokenUsageSchema,
  lastSuccessfulGenerationAt: z.iso.datetime().nullable(),
  lastAttemptedGenerationAt: z.iso.datetime().nullable(),
}).strict();
export type GeneratedTemplateModelUsage = z.infer<typeof GeneratedTemplateModelUsageSchema>;

export const GeneratedTemplateDailyUsageSchema = z.object({
  modelId: z.string().min(1),
  requestsToday: z.number().int().nonnegative(),
  requestsComplete: z.boolean(),
  inputTokensToday: z.number().int().nonnegative().nullable(),
  inputTokensComplete: z.boolean(),
}).strict();
export type GeneratedTemplateDailyUsage = z.infer<typeof GeneratedTemplateDailyUsageSchema>;

export const GoogleProviderQuotaRecordSchema = z.object({
  category: z.enum(["Requests", "Input tokens", "Unclassified"]),
  tier: z.string().min(1),
  window: z.string().min(1),
  priority: z.enum(["priority", "not priority", "unspecified"]),
  metric: z.string(),
  unit: z.string(),
  effectiveLimit: z.number().nullable(),
  source: z.literal("Google Cloud Service Usage"),
  retrievedAt: z.iso.datetime(),
}).strict();
export const GoogleProviderModelQuotaSchema = z.object({
  modelId: z.string().min(1),
  status: z.enum(["available", "no_exact_model_quota", "authentication_failed", "permission_denied", "api_error", "not_configured"]),
  quotas: z.array(GoogleProviderQuotaRecordSchema),
}).strict();
export const GoogleProviderQuotaSchema = z.object({
  provider: z.literal("google"),
  models: z.array(GoogleProviderModelQuotaSchema),
  retrievedAt: z.iso.datetime().nullable(),
}).strict();
export type GoogleProviderQuota = z.infer<typeof GoogleProviderQuotaSchema>;

export const GeneratedTemplateModelUsageResponseSchema = z.object({
  models: z.array(GeneratedTemplateModelUsageSchema).min(1),
  dailyUsageDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  dailyUsage: z.array(GeneratedTemplateDailyUsageSchema),
  providerQuota: GoogleProviderQuotaSchema,
  trackingMayBeIncomplete: z.literal(true),
  recordingFailureObserved: z.boolean(),
}).strict();
export type GeneratedTemplateModelUsageResponse = z.infer<typeof GeneratedTemplateModelUsageResponseSchema>;

export const GeneratedTemplateStatusSchema = z.enum(["draft", "active", "archived"]);
export const GeneratedTemplateCategorySchema = z.enum(["restaurant", "cafe-bakery", "personal", "furniture-interior", "business-services"]);

export const GeneratedTemplateSchema = z.object({
  templateId: GeneratedTemplateIdSchema,
  /** Historical generated templates default to Cafe & Bakery. */
  category: GeneratedTemplateCategorySchema.default("cafe-bakery"),
  displayName: GeneratedTemplateDisplayNameSchema,
  description: PlainDescriptionSchema,
  designConfig: GeneratedTemplateDesignConfigSchema,
  /** Optional for records created before generated templates stored café content defaults. */
  contentConfig: CafeWebsiteContentV3Schema.optional(),
  contentRevision: z.number().int().positive().optional(),
  configSchemaVersion: z.literal(GENERATED_TEMPLATE_CONFIG_SCHEMA_VERSION),
  compatibility: GeneratedTemplateCompatibilitySchema,
  status: GeneratedTemplateStatusSchema,
  /** Independent from lifecycle status; hidden templates remain saved records. */
  isVisible: z.boolean().default(true),
  createdAt: z.iso.datetime(),
  generationMetadata: GeneratedTemplateGenerationMetadataSchema.optional(),
}).strict();
export type GeneratedTemplate = z.infer<typeof GeneratedTemplateSchema>;

export const GeneratedTemplateListSchema = z.object({
  templates: z.array(GeneratedTemplateSchema),
  limit: z.number().int().min(1).max(100),
  offset: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
}).strict();
export type GeneratedTemplateList = z.infer<typeof GeneratedTemplateListSchema>;

export const PublicGeneratedTemplateCollectionSchema = z.object({
  templates: z.array(GeneratedTemplateSchema.pick({ templateId: true, category: true, displayName: true, description: true, designConfig: true, configSchemaVersion: true, compatibility: true, status: true, isVisible: true, createdAt: true })),
}).strict();
export type PublicGeneratedTemplateCollection = z.infer<typeof PublicGeneratedTemplateCollectionSchema>;

/** Safe design and content data required by the public Café preview renderer. */
export const PublicGeneratedTemplatePreviewSchema = z.object({
  templateId: GeneratedTemplateIdSchema,
  category: z.literal("cafe-bakery"),
  displayName: GeneratedTemplateDisplayNameSchema,
  description: PlainDescriptionSchema,
  designConfig: GeneratedTemplateDesignConfigSchema,
  contentConfig: CafeWebsiteContentV3Schema.optional(),
  configSchemaVersion: z.literal(GENERATED_TEMPLATE_CONFIG_SCHEMA_VERSION),
  compatibility: GeneratedTemplateSchema.shape.compatibility,
}).strict();
export type PublicGeneratedTemplatePreview = z.infer<typeof PublicGeneratedTemplatePreviewSchema>;

export const PublicGeneratedTemplatePreviewCollectionSchema = z.object({
  templates: z.array(PublicGeneratedTemplatePreviewSchema),
}).strict();
export type PublicGeneratedTemplatePreviewCollection = z.infer<typeof PublicGeneratedTemplatePreviewCollectionSchema>;
