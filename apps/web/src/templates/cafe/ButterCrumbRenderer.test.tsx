import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeTemplateDefaults } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { ButterCrumbRenderer } from "./ButterCrumbRenderer";

const context = {
  content: createInitialCafeTemplateDefaults("butter-crumb"),
  mode: "preview",
  media: { resolve: (source: string) => source },
  navigation: { path: "/site/template-butter-crumb", navigate: () => undefined },
  actions: {},
} as unknown as PublicRendererContext;
const render = () => renderToStaticMarkup(createElement(ButterCrumbRenderer, { context }));

test("Butter & Crumb mobile menu closed by default", () => {
  const html = render();
  assert.match(html, /data-template-renderer="butter-crumb"/u);
  // The server markup has the toggle collapsed and the sheet closed; the sheet only collapses the header once JavaScript marks the page enhanced.
  assert.match(html, /<button class="bcw-menu-btn" type="button" aria-expanded="false" aria-controls="bcw-sheet">/u);
  assert.match(html, /<div class="bcw-sheet" id="bcw-sheet" inert="" data-state="closed">/u);
  assert.doesNotMatch(html, /bcw-sheet is-open/u);
  assert.doesNotMatch(html, /data-enhanced=/u);
  // Saved navigation keeps working: the section ids are unchanged.
  for (const id of ["home", "menu", "about", "gallery", "contact", "contacts"]) assert.match(html, new RegExp(` id="${id}"`, "u"));
});
