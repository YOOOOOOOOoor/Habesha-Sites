import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { GENERATED_TEMPLATE_PREVIEW_CONFIG } from "@/templates/templatePreview";
import { GeneratedTemplateThumbnail } from "./GeneratedTemplateThumbnail";

const templateId = "generated-thumbnail-coffee-1234";
const render = (designConfig: unknown, isVisible = true) => renderToStaticMarkup(createElement(GeneratedTemplateThumbnail, {
  templateId, displayName: "Coffee House", designConfig, isVisible,
}));

test("generated template thumbnail uses its saved config in the shared cafe renderer", () => {
  const config = { ...GENERATED_TEMPLATE_PREVIEW_CONFIG, palette: { ...GENERATED_TEMPLATE_PREVIEW_CONFIG.palette, primary: "#123456" } };
  const html = render(config);
  assert.match(html, new RegExp(`data-generated-template-thumbnail="${templateId}"`, "u"));
  assert.match(html, /data-generated="true"/u);
  assert.match(html, /--cafe-gen-primary:#123456/u);
  assert.match(html, /cafe-generated-config/u);
  assert.match(html, /Jebena Buna/u);
});

test("different saved configurations produce distinct thumbnails and updated configs replace the old preview", () => {
  const original = { ...GENERATED_TEMPLATE_PREVIEW_CONFIG, palette: { ...GENERATED_TEMPLATE_PREVIEW_CONFIG.palette, primary: "#176b4e" } };
  const edited = { ...original, palette: { ...original.palette, primary: "#123456" }, hero: { ...original.hero, layout: "centered" as const } };
  const originalHtml = render(original);
  const editedHtml = render(edited);
  assert.match(originalHtml, /--cafe-gen-primary:#176b4e/u);
  assert.match(editedHtml, /--cafe-gen-primary:#123456/u);
  assert.match(editedHtml, /data-hero-layout="centered"/u);
  assert.notEqual(originalHtml, editedHtml, "the library preview changes when a refreshed saved config is supplied");
});

test("hidden generated templates still render their actual preview", () => {
  const html = render(GENERATED_TEMPLATE_PREVIEW_CONFIG, false);
  assert.match(html, /data-template-visible="false"/u);
  assert.match(html, /data-generated="true"/u);
  assert.match(html, /--cafe-gen-primary:#176b4e/u);
});

test("invalid preview configuration shows a graceful placeholder instead of unrelated imagery", () => {
  const html = render({ palette: { primary: "not-a-color" } });
  assert.match(html, /Coffee House preview unavailable/u);
  assert.match(html, /Preview unavailable/u);
  assert.doesNotMatch(html, /data-generated="true"|<img\b/u);
});
