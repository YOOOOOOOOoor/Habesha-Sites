import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeTemplateDefaults } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { UrbanCafeRenderer } from "./UrbanCafeRenderer";

const content = createInitialCafeTemplateDefaults("cafe-urban");
const context = {
  content,
  mode: "preview",
  media: { resolve: (source: string) => source },
  navigation: { path: "/site/template-cafe-urban", navigate: () => undefined },
  actions: {},
} as unknown as PublicRendererContext;
const render = () => renderToStaticMarkup(createElement(UrbanCafeRenderer, { context }));

test("Urban menu photo pop-up markup when server-rendered", () => {
  const html = render();
  assert.match(html, /data-template-renderer="cafe-urban"/u);
  // One shared poster dialog, closed on the server; items are plain buttons that still show everything without JavaScript.
  assert.equal(html.match(/<dialog[^>]*class="ux-pop"/gu)?.length, 1);
  assert.doesNotMatch(html, /<dialog[^>]*\sopen/u);
  const items = content.menu!.categories.flatMap((category) => category.items);
  assert.equal(html.match(/<button type="button" class="ux-row" aria-haspopup="dialog" aria-controls="ux-pop">/gu)?.length, items.length);
  for (const item of items) assert.ok(html.includes(`>${item.name.replace(/&/gu, "&amp;")}<`), `${item.name} is readable without JavaScript`);
  // Category filters need JavaScript, so the server renders no filter buttons and hides no category.
  assert.doesNotMatch(html, /ux-board-tabs|aria-pressed/u);
  assert.doesNotMatch(html, /class="ux-board-group"[^>]*hidden/u);
  // Thumbnails are decorative, lazy and sized; items without a photo get the type tile, never an empty image.
  assert.match(html, /<span class="ux-thumb[^"]*"><img src="[^"]+" alt="" width="72" height="72" loading="lazy" decoding="async"\/>/u);
  const withoutPhoto = items.filter((item) => !item.imageUrl).length;
  assert.ok(withoutPhoto > 0);
  assert.equal(html.match(/<span class="ux-thumb[^"]*"><span class="ux-type" aria-hidden="true">/gu)?.length ?? 0, withoutPhoto);
  assert.doesNotMatch(html, /<img[^>]*src=""/u);
  // No links to menu-item pages (those routes show the home page on this template).
  assert.doesNotMatch(html, /\/menu\//u);
  // The condensed bar is hidden and inert until the poster leaves the screen.
  assert.match(html, /<div class="ux-bar" inert="" data-state="hidden">/u);
  // The live header and hero are still rendered, and saved navigation keeps working.
  assert.match(html, /<div class="urban-poster"><header class="urban-header">/u);
  assert.match(html, /<section class="urban-hero" id="home"/u);
  for (const id of ["home", "menu", "about", "gallery", "contact", "contacts"]) assert.match(html, new RegExp(` id="${id}"`, "u"));
  // Pop-ups and the bar come before the footer, and nothing follows the footer.
  assert.match(html, /<\/footer><\/main>$/u);
});

test("Urban follows the prototype order: numbered from the hero, favourites headline, reviews before the visit section", () => {
  const withReviews = { ...context, actions: { publicReviews: createElement("div", { className: "review-slot" }, "Reviews") } } as unknown as PublicRendererContext;
  const html = renderToStaticMarkup(createElement(UrbanCafeRenderer, { context: withReviews }));
  // House favourites carry the poster headline and are numbered right after the hero (01).
  assert.match(html, /<p class="ux-kicker">02 \/ [^<]+<\/p><h2 id="ux-featured-title">On the bar<br\/>right now<\/h2>/u);
  const kickers = [...html.matchAll(/<p class="ux-kicker">(\d\d) \/ /gu)].map((match) => match[1]);
  assert.deepEqual(kickers, kickers.map((_, index) => String(index + 2).padStart(2, "0")), "section numbers run in order from 02");
  // Reviews sit in the Urban panel just before the visit section, not after it.
  const reviews = html.indexOf('class="ux-reviews"');
  assert.ok(reviews > 0 && html.includes("Word on the street") && html.includes("review-slot"));
  assert.ok(reviews < html.indexOf('class="ux-visit'), "reviews come before the visit section");
  assert.doesNotMatch(html, /class="urban-reviews"/u);
  // The story title is sized to fit its longest word; the bar's inline nav lists sections only.
  assert.match(html, /<h2 id="ux-about-title" style="--ux-fit:\d+">/u);
  assert.doesNotMatch(html.slice(html.indexOf('class="ux-bar-nav"'), html.indexOf("</nav>", html.indexOf('class="ux-bar-nav"'))), />Home</u);
});
