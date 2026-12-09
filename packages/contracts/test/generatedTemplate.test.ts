import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CafeWebsiteAnyContentSchema,
  CafeTemplateDesignIdSchema,
  GENERATED_TEMPLATE_CONFIG_SCHEMA_VERSION,
  GeneratedTemplateDesignConfigSchema,
  GeneratedTemplateDesignControlsSchema,
  GeneratedTemplateIdSchema,
  GeneratedTemplateSchema,
  normalizeGeneratedTemplateDesignConfig,
  createInitialCafeSampleContent,
  createInitialCafeTemplateDefaults,
  upgradeCafeWebsiteContent,
  upgradeCafeWebsiteContentV2,
} from "@habesha/contracts";

const designConfig = {
  palette: { primary: "#315b44", secondary: "#b78047", background: "#f5f3ec", surface: "#ffffff", text: "#202a24", mutedText: "#526057", accent: "#b78047", border: "#d9ded5" },
  typography: { preset: "editorial-serif", scale: "expressive", headingWeight: "medium" },
  globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
  header: { alignment: "left", surface: "transparent", navigationStyle: "underline" },
  hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "none" },
  menu: { presentation: "editorial", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
  about: { layout: "split", imagePosition: "left", textAlignment: "left" },
  gallery: { presentation: "grid", columns: 3, imageShape: "landscape" },
  contact: { layout: "split", alignment: "left", mapAction: "button" },
  footer: { presentation: "minimal", divider: "solid" },
  cards: { style: "soft", radius: "rounded" },
  responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "image-first", mobileMenuColumns: 1 },
} as const;

const generatedTemplate = {
  templateId: "generated-noir-garden-a1b2c3",
  category: "cafe-bakery",
  displayName: "Noir Garden",
  description: "A dark, editorial cafe design with warm accents.",
  designConfig,
  configSchemaVersion: GENERATED_TEMPLATE_CONFIG_SCHEMA_VERSION,
  compatibility: { templateId: "cafe", templateVersion: "3", supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "custom"] },
  status: "draft",
  isVisible: true,
  createdAt: "2026-11-18T00:00:00.000Z",
  generationMetadata: { provider: "gemini", model: "gemini-example", compatibilityInstructionsVersion: "1.0.0", promptSha256: "a".repeat(64), generatedAt: "2026-11-18T00:00:00.000Z" },
} as const;

test("generated template design accepts complete declarative config and metadata", () => {
  assert.deepEqual(GeneratedTemplateSchema.parse(generatedTemplate), generatedTemplate);
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse(designConfig).success, true);
});

test("generated template config rejects unsupported enums, colors and missing required fields", () => {
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse({ ...designConfig, hero: { ...designConfig.hero, layout: "freeform" } }).success, false);
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse({ ...designConfig, palette: { ...designConfig.palette, primary: "red" } }).success, false);
  const { footer: _footer, ...missingFooter } = designConfig;
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse(missingFooter).success, false);
});

test("strict generated-template schemas reject unknown props, markup, code and external-resource fields", () => {
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse({ ...designConfig, rendererSource: "<script>alert(1)</script>" }).success, false);
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse({ ...designConfig, hero: { ...designConfig.hero, backgroundImageUrl: "https://attacker.example/a.png" } }).success, false);
  assert.equal(GeneratedTemplateSchema.safeParse({ ...generatedTemplate, description: "<img src=x onerror=alert(1)>" }).success, false);
  assert.equal(GeneratedTemplateSchema.safeParse({ ...generatedTemplate, designConfig: { ...designConfig, header: { ...designConfig.header, onClick: "eval(1)" } } }).success, false);
});

test("generated template IDs use a separate stable namespace", () => {
  assert.equal(GeneratedTemplateIdSchema.safeParse("generated-noir-garden-a1b2c3").success, true);
  for (const id of ["premium-coffee", "cafe", "generated-UPPER", "generated-bad/id", "generated-"]) {
    assert.equal(GeneratedTemplateIdSchema.safeParse(id).success, false, id);
  }
});

test("generated templates reject unknown or duplicate editor section identifiers", () => {
  assert.equal(GeneratedTemplateSchema.safeParse({
    ...generatedTemplate,
    compatibility: { ...generatedTemplate.compatibility, supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "seo"] },
  }).success, false);
  assert.equal(GeneratedTemplateSchema.safeParse({
    ...generatedTemplate,
    compatibility: { ...generatedTemplate.compatibility, supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "faq"] },
  }).success, false);
});

test("all six existing built-in designs and v1, v2 and v3 cafe content remain valid", () => {
  const builtInIds = ["modern-editorial", "premium-coffee", "minimal-cafe", "artisan-roastery", "contemporary-bistro", "ethiopian-heritage"] as const;
  for (const id of builtInIds) {
    assert.equal(CafeTemplateDesignIdSchema.parse(id), id);
    assert.equal(createInitialCafeTemplateDefaults(id).presentation.design, id);
  }
  const v1 = createInitialCafeSampleContent({ slug: "legacy-v1", businessName: "Legacy Cafe", description: "Legacy cafe content." });
  const v2 = upgradeCafeWebsiteContent(v1);
  const v3 = upgradeCafeWebsiteContentV2(v2);
  for (const existingContent of [v1, v2, v3]) assert.equal(CafeWebsiteAnyContentSchema.safeParse(existingContent).success, true);
});

test("configuration schema version is explicit and rejects unsupported versions", () => {
  assert.equal(generatedTemplate.configSchemaVersion, 1);
  assert.equal(GeneratedTemplateSchema.safeParse({ ...generatedTemplate, configSchemaVersion: 2 }).success, false);
});

test("legacy saved v1 menu configurations receive safe defaults and preserve their meaning", () => {
  const legacy = structuredClone(designConfig) as Record<string, unknown>;
  const menu = { ...(legacy.menu as Record<string, unknown>) };
  delete menu.imagePlacement;
  delete menu.categoryNavigation;
  menu.presentation = "cards";
  legacy.menu = menu;
  const parsed = normalizeGeneratedTemplateDesignConfig(legacy);
  assert.equal(parsed.menu.imagePlacement, "top");
  assert.equal(parsed.menu.categoryNavigation, "tabs");
  assert.equal(normalizeGeneratedTemplateDesignConfig(parsed).menu.presentation, "image-card");
  assert.equal(GENERATED_TEMPLATE_CONFIG_SCHEMA_VERSION, 1, "JSONB extension remains backwards-compatible with the stored v1 schema version");
});

test("design control contract rejects unsupported menu choices and insufficient palette contrast", () => {
  const controls = { palette: { primary: "#234638", secondary: "#79532f", background: "#f7f5ec", surface: "#ffffff", text: "#1d2922", mutedText: "#4e594f", accent: "#8c602f", border: "#d8ddd4" }, typography: designConfig.typography, globalStyle: designConfig.globalStyle, cards: designConfig.cards, menu: { ...designConfig.menu, presentation: "image-card", imagePlacement: "left", categoryNavigation: "tabs" } };
  assert.equal(GeneratedTemplateDesignControlsSchema.safeParse(controls).success, true);
  assert.equal(GeneratedTemplateDesignControlsSchema.safeParse({ ...controls, menu: { ...controls.menu, presentation: "carousel" } }).success, false);
  assert.equal(GeneratedTemplateDesignControlsSchema.safeParse({ ...controls, palette: { ...controls.palette, text: "#ffffff" } }).success, false);
});
