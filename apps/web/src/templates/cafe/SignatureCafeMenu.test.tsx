import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeWebsiteContent, createInitialWebsiteTemplateContent, createMenuItemRouteKey, upgradeCafeWebsiteContent } from "@habesha/contracts";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { CafeWebsiteTemplate } from "./CafeWebsiteTemplate";
import { signatureMenuResults } from "./SignatureCafeMenu";

type TemplateContent = Parameters<typeof CafeWebsiteTemplate>[0]["content"];

/** The default café: Signature (modern-editorial) with the v3 sample menu. */
const signature = () => createInitialWebsiteTemplateContent("cafe", "3", { slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe." }).content as CafeWebsiteContentV3;
const render = (content: TemplateContent, routePath: string, extra: Partial<Parameters<typeof CafeWebsiteTemplate>[0]> = {}) => renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content, routePath, ...extra }));
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;
const jebenaKey = createMenuItemRouteKey("signature-coffee-ceremony", "traditional-jebena-buna");

test("Signature Menu renders the editorial menu page instead of the shared catalog", () => {
  const html = render(signature(), "/site/luna-cafe/menu");
  assert.match(html, /data-signature-page="menu"/u);
  assert.match(html, /<div class="sg-mn">/u);
  assert.doesNotMatch(html, /cafe-preview-header|aria-label="Menu category"|All Categories/u);
  assert.equal(count(html, /<h1/gu), 1);
  assert.match(html, /<h1 class="sg-mn-title">Our Menu<\/h1>/u);
  // Contents strip: one entry per category with dishes, lettered, with counts. Empty categories are left out.
  assert.match(html, /<nav class="sg-mn-contents" aria-label="Menu sections">/u);
  assert.match(html, /Coffee &amp; Tea<span class="sg-mn-chip-count"><span class="sg-sr-only">, <\/span>4 dishes/u);
  assert.match(html, /Breakfast &amp; Bakery<span class="sg-mn-chip-count"><span class="sg-sr-only">, <\/span>2 dishes/u);
  assert.doesNotMatch(html, /Light Bites/u);
  // One spread per category, alternating sides, with every dish linked to its own page.
  assert.match(html, /class="sg-mn-spread sg-mn-spread--even" id="sg-mn-cat-signature-coffee-ceremony"/u);
  assert.match(html, /class="sg-mn-spread sg-mn-spread--odd" id="sg-mn-cat-morning-plates-bakery"/u);
  for (const name of ["Traditional Jebena Buna", "Cardamom Spiced Macchiato", "Gedeb Washed Pour-Over", "Shai Beshenna \\(Spiced Black Tea\\)", "Honey &amp; Niter Kibbeh Chechebsa", "Toasted Sesame &amp; Honey Twist"]) assert.match(html, new RegExp(`class="sg-mn-entry-name">${name}<`, "u"));
  assert.match(html, new RegExp(`href="/site/luna-cafe/menu/${jebenaKey}"`, "u"));
  assert.match(html, /class="sg-mn-entry-price">ETB\s180\.00</u);
  // "House favourite" marks exactly the featured dishes; the folio is decorative.
  const featured = signature().menu!.categories.flatMap((category) => category.items).filter((item) => item.featured).length;
  assert.equal(count(html, /class="sg-mn-tag">House favourite</gu), featured);
  assert.match(html, /class="sg-mn-folio" aria-hidden="true"/u);
  // The cover is the first featured dish with a photograph, captioned as a figure.
  assert.match(html, /<figure class="sg-mn-cover">[\s\S]*?<b>Fig\. 1<\/b> Traditional Jebena Buna<\/figcaption>/u);
  assert.match(html, /class="sg-btn" href="\/site\/luna-cafe#contacts">Visit us/u);
});

test("Signature Menu marks Menu as the current page and keeps the shared header", () => {
  const menu = render(signature(), "/site/luna-cafe/menu");
  assert.match(menu, /<a href="\/site\/luna-cafe\/menu" data-nav="menu" aria-current="page">Menu<\/a>/u);
  assert.equal(count(menu, /aria-current="page"/gu), 1);
  assert.match(menu, /<a href="\/site\/luna-cafe" data-nav="home">Home<\/a>/u);
  const item = render(signature(), `/site/luna-cafe/menu/${jebenaKey}`);
  assert.match(item, /data-nav="menu" aria-current="page">Menu<\/a>/u);
  const home = render(signature(), "/site/luna-cafe");
  assert.match(home, /data-nav="home" aria-current="page">Home<\/a>/u);
  assert.doesNotMatch(home, /data-signature-page|data-nav="menu" aria-current/u);
});

test("Signature Menu honours a ?category= deep link", () => {
  const active = (html: string) => html.match(/<button type="button" aria-current="true"><span class="sg-mn-chip-letter" aria-hidden="true">([A-Z])<\/span>([^<]+)</u)?.slice(1);
  assert.deepEqual(active(render(signature(), "/site/luna-cafe/menu")), ["A", "Coffee &amp; Tea"]);
  assert.deepEqual(active(render(signature(), "/site/luna-cafe/menu?category=morning-plates-bakery")), ["B", "Breakfast &amp; Bakery"]);
  assert.deepEqual(active(render(signature(), "/site/luna-cafe/menu?category=morning-plates-bakery#top")), ["B", "Breakfast &amp; Bakery"]);
  // Unknown or empty categories fall back to the first section.
  assert.deepEqual(active(render(signature(), "/site/luna-cafe/menu?category=spiced-teas-refreshers")), ["A", "Coffee &amp; Tea"]);
  assert.deepEqual(active(render(signature(), "/site/luna-cafe/menu?category=nope")), ["A", "Coffee &amp; Tea"]);
});

test("Signature dish page shows the dish, its price, breadcrumb, reviews and related dishes", () => {
  const publicReviews = createElement("section", { id: "public-reviews" }, "Approved guest reviews");
  const html = render(signature(), `/site/luna-cafe/menu/${jebenaKey}`, { publicReviews });
  assert.match(html, /data-signature-page="menu-item"/u);
  assert.doesNotMatch(html, /cafe-preview-header|About This Drink|You May Also Like/u);
  assert.equal(count(html, /<h1/gu), 1);
  assert.match(html, /<h1[^>]*>Traditional Jebena Buna<\/h1>/u);
  assert.match(html, /class="sg-item-price">ETB\s180\.00</u);
  assert.match(html, /Slow-brewed in a seasoned black clay jebena/u);
  assert.match(html, /class="sg-mn-tag">House favourite</u);
  assert.match(html, /<nav class="sg-item-crumbs" aria-label="Breadcrumb"><a href="\/site\/luna-cafe\/menu">Menu<\/a><span aria-hidden="true">\/<\/span><a href="\/site\/luna-cafe\/menu\?category=signature-coffee-ceremony">Coffee &amp; Tea<\/a>/u);
  assert.match(html, /aria-current="page">Traditional Jebena Buna</u);
  assert.match(html, /href="\/site\/luna-cafe\/menu">Back to menu/u);
  // Reviews come after the dish and before the related dishes.
  assert.equal(count(html, /id="public-reviews"/gu), 1);
  assert.ok(html.indexOf("sg-item-price") < html.indexOf("public-reviews"));
  assert.ok(html.indexOf("public-reviews") < html.indexOf("More from the menu"));
  // Up to three related dishes, from the same category first, never the dish itself.
  const related = html.slice(html.indexOf("More from the menu"));
  const relatedNames = [...related.matchAll(/class="sg-item-related-name">([^<]+)</gu)].map((match) => match[1]);
  assert.deepEqual(relatedNames, ["Cardamom Spiced Macchiato", "Gedeb Washed Pour-Over", "Shai Beshenna (Spiced Black Tea)"]);
  // A dish without a photograph gets the typographic layout; a small category borrows related dishes from others.
  const twist = render(signature(), `/site/luna-cafe/menu/${createMenuItemRouteKey("morning-plates-bakery", "toasted-sesame-honey-twist")}`);
  assert.match(twist, /<h1[^>]*>Toasted Sesame &amp; Honey Twist<\/h1>/u);
  assert.match(twist, /class="sg-item-price">ETB\s195\.00</u);
  const twistRelated = [...twist.slice(twist.indexOf("More from the menu")).matchAll(/class="sg-item-related-name">([^<]+)</gu)].map((match) => match[1]);
  assert.equal(twistRelated[0], "Honey &amp; Niter Kibbeh Chechebsa");
  assert.equal(twistRelated.length, 3);
  // Gallery and editor previews pass preview reviews instead; they appear once, in the same place.
  const previewReviews = createElement("section", { id: "preview-reviews" }, "No reviews yet for Luna Cafe.");
  const preview = render(signature(), `/site/luna-cafe/menu/${jebenaKey}`, { previewReviews });
  assert.equal(count(preview, /id="preview-reviews"/gu), 1);
  assert.ok(preview.indexOf("preview-reviews") < preview.indexOf("More from the menu"));
  assert.doesNotMatch(render(signature(), "/site/luna-cafe/menu", { previewReviews }), /preview-reviews/u);
});

test("Signature dish routes that do not resolve show the menu with a note", () => {
  const html = render(signature(), `/site/luna-cafe/menu/${createMenuItemRouteKey("signature-coffee-ceremony", "retired-dish")}`);
  assert.match(html, /data-signature-page="menu"/u);
  assert.match(html, /role="status"[^>]*>This dish isn’t on the menu\.|role="status"[^>]*>This dish isn't on the menu\./u);
  assert.match(html, /<h1 class="sg-mn-title">Our Menu<\/h1>/u);
});

test("Signature menu search and Refine filters narrow the dishes by text, price and rating", () => {
  const categories = signature().menu!.categories.filter((category) => category.items.length > 0);
  const names = (result: ReturnType<typeof signatureMenuResults>) => result.results.map((entry) => entry.item.name);
  const all = signatureMenuResults(categories, {});
  assert.equal(all.filtering, false);
  assert.equal(all.results.length, 6);
  // Search matches names and descriptions, ignoring case, and groups matches by category in menu order.
  const honey = signatureMenuResults(categories, { search: "HONEY" });
  assert.equal(honey.filtering, true);
  assert.deepEqual(names(honey), ["Cardamom Spiced Macchiato", "Gedeb Washed Pour-Over", "Honey & Niter Kibbeh Chechebsa", "Toasted Sesame & Honey Twist"]);
  assert.deepEqual(honey.groups.map((group) => group.entries.length), [2, 2]);
  assert.deepEqual(names(signatureMenuResults(categories, { search: "zzzz" })), []);
  // Price bounds are inclusive.
  assert.deepEqual(names(signatureMenuResults(categories, { maximumPrice: "190" })), ["Traditional Jebena Buna", "Shai Beshenna (Spiced Black Tea)"]);
  assert.deepEqual(names(signatureMenuResults(categories, { minimumPrice: "260", maximumPrice: "420" })), ["Gedeb Washed Pour-Over", "Honey & Niter Kibbeh Chechebsa"]);
  // Rating uses the public summaries: minimum stars, or dishes without a rating.
  const ratings = new Map([["signature-coffee-ceremony/traditional-jebena-buna", { averageRating: 4.6, total: 12 }], ["morning-plates-bakery/honey-niter-kibbeh-chechebsa", { averageRating: 3.2, total: 4 }]]);
  const lookup = (key: string) => ratings.get(key);
  assert.deepEqual(names(signatureMenuResults(categories, { rating: "4" }, lookup)), ["Traditional Jebena Buna"]);
  assert.deepEqual(names(signatureMenuResults(categories, { rating: "3" }, lookup)), ["Traditional Jebena Buna", "Honey & Niter Kibbeh Chechebsa"]);
  assert.equal(signatureMenuResults(categories, { rating: "no-rating" }, lookup).results.length, 4);
  // Filters combine.
  assert.deepEqual(names(signatureMenuResults(categories, { search: "honey", maximumPrice: "200", rating: "no-rating" }, lookup)), ["Toasted Sesame & Honey Twist"]);
});

test("Signature menu works for upgraded v2 content and categories without photographs", () => {
  const v2 = upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "old-cafe", businessName: "Old Cafe", description: "A cafe." }));
  assert.equal(v2.presentation.design, "modern-editorial");
  const html = render(v2, "/site/old-cafe/menu");
  assert.match(html, /data-signature-page="menu"/u);
  const plain = signature();
  plain.menu!.categories = [{ id: "tea", name: "Tea", items: [{ id: "shai", name: "Shai", price: { amount: 90, currency: "ETB" }, featured: false }] }];
  const typographic = render(plain, "/site/luna-cafe/menu");
  assert.match(typographic, /class="sg-mn-spread sg-mn-spread--even sg-mn-spread--type"/u);
  assert.doesNotMatch(typographic, /<img/u);
  const empty = signature();
  empty.menu!.categories = [];
  assert.match(render(empty, "/site/luna-cafe/menu"), /Menu coming soon\./u);
});

test("other built-in designs and generated templates keep the shared menu and item pages", () => {
  for (const design of ["premium-coffee", "minimal-cafe", "artisan-roastery", "contemporary-bistro", "ethiopian-heritage"] as const) {
    const content = signature();
    content.presentation.design = design;
    for (const routePath of ["/site/luna-cafe/menu", `/site/luna-cafe/menu/${jebenaKey}`]) {
      const html = render(content, routePath);
      assert.doesNotMatch(html, /sg-site|sg-mn|sg-item-/u, `${design} ${routePath} should not use the Signature menu`);
      assert.match(html, /Traditional Jebena Buna/u);
    }
  }
});
