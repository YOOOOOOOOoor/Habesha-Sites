import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { TemplatePicker } from "./TemplatePicker";
import type { GeneratedTemplate } from "@habesha/contracts";
import { GENERATED_TEMPLATE_PREVIEW_CONFIG } from "@/templates/templatePreview";
import { StaticRouter } from "react-router";
import { listCafePresentationTemplates } from "@/templates/registry";

const visibleCafeTemplates = listCafePresentationTemplates().map(({ id }) => ({ templateId: id, isVisible: true as const }));

test("template picker presents all six previews and selects Signature by default", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/" }, createElement(TemplatePicker, { value: "modern-editorial", onChange: () => undefined, templateVisibility: visibleCafeTemplates })));
  for (const name of ["Signature", "Urban", "Heritage"]) assert.ok(html.includes(name));
  assert.equal((html.match(/aria-pressed="true"/gu) ?? []).length, 2, "the active category and the selected design are both marked pressed");
  assert.match(html, /aria-label="Preview Signature"/u);
  assert.match(html, /Default selection/u);
});

test("visible generated designs can be selected and preview their saved design configuration", () => {
  const generated: GeneratedTemplate = {
    templateId: "generated-picker-roastery",
    displayName: "Generated Roastery",
    description: "Saved generated configuration",
    category: "cafe-bakery",
    designConfig: GENERATED_TEMPLATE_PREVIEW_CONFIG,
    configSchemaVersion: 1,
    compatibility: { templateId: "cafe", templateVersion: "3", supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "custom"] },
    status: "draft",
    isVisible: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/" }, createElement(TemplatePicker, {
    value: "modern-editorial",
    onChange: () => undefined,
    generatedTemplates: [generated, { ...generated, templateId: "generated-picker-hidden", isVisible: false }, { ...generated, templateId: "generated-picker-archived", status: "archived" }],
    templateVisibility: visibleCafeTemplates,
  })));
  assert.equal((html.match(/aria-pressed="/gu) ?? []).length, 11, "category controls, three visible built-ins, and one visible generated design are rendered");
  assert.match(html, /Generated Roastery/u);
  assert.doesNotMatch(html, /AI generated|AI-generated/u);
  assert.match(html, /generated-picker-roastery/u);
  assert.match(html, /Copied into the new website/u);
  assert.match(html, /data-generated-typography="editorial-serif"/u);
  assert.doesNotMatch(html, /generated-picker-hidden|generated-picker-archived/u);
  assert.match(html, /Preview generated template Generated Roastery/u);
  const selectedHtml = renderToStaticMarkup(createElement(StaticRouter, { location: "/" }, createElement(TemplatePicker, { value: "modern-editorial", selectedGeneratedTemplateId: generated.templateId, onChange: () => undefined, onSelectGenerated: () => undefined, generatedTemplates: [generated], templateVisibility: visibleCafeTemplates })));
  assert.match(selectedHtml, /aria-pressed="true"[^>]*><div><span class="font-semibold">Generated Roastery/u);
  assert.match(selectedHtml, /data-generated-typography="editorial-serif"/u);
});

test("hidden built-in templates are omitted from website creation choices", () => {
  const visibility = [
    { templateId: "modern-editorial", isVisible: true as const },
    { templateId: "cafe-heritage", isVisible: true as const },
  ];
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/" }, createElement(TemplatePicker, { value: "modern-editorial", onChange: () => undefined, templateVisibility: visibility })));
  assert.doesNotMatch(html, /data-template-id="cafe-urban"/u);
  assert.match(html, />Signature</u);
});
