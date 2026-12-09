import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { GeneratedTemplateDesignControlsSchema, isGeneratedPaletteReadable } from "@habesha/contracts";
import { GeneratedDesignControlsPanel } from "./GeneratedDesignControlsPanel";
import { applyGeneratedDesignControls, defaultGeneratedDesignControls, generatedDesignControlsFromConfig, GENERATED_MENU_PRESENTATIONS, GENERATED_PALETTE_PRESETS, GENERATED_TYPOGRAPHY_OPTIONS, GENERATED_VISUAL_STYLES, isSafeGeneratedHexColor } from "./generatedDesignControls";
import { GENERATED_TEMPLATE_PREVIEW_CONFIG } from "@/templates/templatePreview";

test("all palette presets use validated hex colors with readable text and controls", () => {
  for (const preset of GENERATED_PALETTE_PRESETS) {
    assert.equal(GeneratedTemplateDesignControlsSchema.safeParse({ ...defaultGeneratedDesignControls(), palette: preset.palette }).success, true, preset.name);
    assert.equal(isGeneratedPaletteReadable(preset.palette), true, preset.name);
    for (const color of Object.values(preset.palette)) assert.equal(isSafeGeneratedHexColor(color), true);
  }
  assert.equal(isSafeGeneratedHexColor("#abc"), false);
  assert.equal(isSafeGeneratedHexColor("#gggggg"), false);
});

test("typography, style, density, spacing, card and menu selectors expose supported options", () => {
  const html = renderToStaticMarkup(createElement(GeneratedDesignControlsPanel, { value: defaultGeneratedDesignControls(), onChange: () => undefined }));
  for (const option of GENERATED_TYPOGRAPHY_OPTIONS) { assert.ok(html.includes(option.name)); assert.ok(html.includes(option.display)); assert.ok(html.includes(option.body)); }
  for (const option of GENERATED_VISUAL_STYLES) assert.ok(html.includes(option.name));
  for (const option of GENERATED_MENU_PRESENTATIONS) { assert.ok(html.includes(option.name)); assert.ok(html.includes(option.detail)); }
  for (const density of ["compact", "balanced", "spacious"]) assert.ok(html.includes(density));
  assert.match(html, /Card style/u);
  assert.match(html, /Section spacing/u);
  assert.match(html, /Content width/u);
  assert.match(html, /aria-label="Accent color"/u);
});

test("controls update the shared design config without changing customer content", () => {
  const controls = defaultGeneratedDesignControls();
  const changed = { ...controls, menu: { ...controls.menu, presentation: "categorized" as const, categoryNavigation: "tabs" as const }, globalStyle: { ...controls.globalStyle, tone: "cinematic" as const, density: "compact" as const } };
  const config = applyGeneratedDesignControls(GENERATED_TEMPLATE_PREVIEW_CONFIG, changed);
  assert.equal(config.menu.presentation, "categorized");
  assert.equal(config.globalStyle.tone, "cinematic");
  assert.equal(config.globalStyle.density, "compact");
  assert.deepEqual(generatedDesignControlsFromConfig(config), changed);
  assert.equal(GENERATED_TEMPLATE_PREVIEW_CONFIG.menu.presentation, "cards");
});
