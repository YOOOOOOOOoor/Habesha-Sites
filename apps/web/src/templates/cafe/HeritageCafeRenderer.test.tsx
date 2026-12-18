import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeTemplateDefaults } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { HeritageCafeRenderer } from "./HeritageCafeRenderer";

const content = createInitialCafeTemplateDefaults("cafe-heritage");
const context = {
  content,
  mode: "preview",
  media: { resolve: (source: string) => source },
  navigation: { path: "/site/template-cafe-heritage", navigate: () => undefined },
  actions: {},
} as unknown as PublicRendererContext;
const render = () => renderToStaticMarkup(createElement(HeritageCafeRenderer, { context }));

test("Heritage menu photo pop-up markup when server-rendered", () => {
  const html = render();
  assert.match(html, /data-template-renderer="cafe-heritage"/u);
  // One shared tasting-card dialog, closed on the server; items are plain buttons that still show everything without JavaScript.
  assert.equal(html.match(/<dialog[^>]*class="hb-taste"/gu)?.length, 1);
  assert.doesNotMatch(html, /<dialog[^>]*\sopen/u);
  const items = content.menu!.categories.flatMap((category) => category.items);
  assert.equal(html.match(/<button type="button" class="hb-row" aria-haspopup="dialog" aria-controls="hb-taste">/gu)?.length, items.length);
  for (const item of items) assert.ok(html.includes(`>${item.name.replace(/&/gu, "&amp;")}<`), `${item.name} is readable without JavaScript`);
  // Thumbnails are decorative, lazy and sized; items without a photo get the woven fallback, never an empty image.
  assert.match(html, /<img alt="" width="60" height="78" loading="lazy" decoding="async" src="[^"]+"\/>|<img src="[^"]+" alt="" width="60" height="78" loading="lazy" decoding="async"\/>/u);
  const withoutPhoto = items.filter((item) => !item.imageUrl).length;
  assert.ok(withoutPhoto > 0);
  assert.ok((html.match(/<span class="hb-thumb"><span class="hb-woven" aria-hidden="true">/gu)?.length ?? 0) === withoutPhoto);
  assert.doesNotMatch(html, /<img[^>]*src=""/u);
  // No links to menu-item pages (those routes show the home page on this template).
  assert.doesNotMatch(html, /\/menu\//u);
  // The condensed bar is hidden and inert until the hero leaves the screen.
  assert.match(html, /<div class="hb-bar" inert="" data-state="hidden">/u);
  // The live hero and header are still rendered, and saved navigation keeps working.
  assert.match(html, /<section class="heritage-hero" id="home">/u);
  assert.match(html, /<header class="heritage-header">/u);
  for (const id of ["home", "menu", "about", "gallery", "contact", "contacts"]) assert.match(html, new RegExp(` id="${id}"`, "u"));
  // Pop-ups and the bar come before the footer, and nothing follows the footer.
  assert.match(html, /<\/footer><\/main>$/u);
});
