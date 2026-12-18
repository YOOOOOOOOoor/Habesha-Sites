import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRestaurantAppearanceDefaults, createRestaurantCatalogDefaults, type SharedWebsiteContentV1 } from "@habesha/contracts";
import { PublicEngagement, PublicReviewsPreview } from "@/features/customer/PublicEngagement";
import { builtInTemplateCatalog } from "../catalog";
import type { PublicRendererContext } from "../rendererRegistry";
import { LuxuryRestaurantRenderer } from "./LuxuryRestaurantRenderer";
import { ContemporaryRestaurantRenderer } from "./ContemporaryRestaurantRenderer";
import type { RestaurantRuntime } from "./restaurantShared";
import { createSableStoneKit, formatMenuPrice, readableOn } from "./sableStone/sableStoneKit";
import { SableStoneDish } from "./sableStone/SableStoneDish";

const base = "/site/sable-stone";

function makeContext(content: SharedWebsiteContentV1, path: string, mode: "preview" | "published" = "published", templateId = "restaurant-heritage"): PublicRendererContext {
  const template = builtInTemplateCatalog.find((entry) => entry.id === templateId)!;
  return {
    template, content, designConfiguration: template.defaultDesign, mode, actions: {},
    media: { resolve: (source) => typeof source === "string" ? source : source.url },
    navigation: { path: `${base}${path === "/" ? "" : path}`, navigate: () => undefined },
  };
}

const render = (content: SharedWebsiteContentV1, path: string, mode: "preview" | "published" = "published") =>
  renderToStaticMarkup(createElement(LuxuryRestaurantRenderer, { context: makeContext(content, path, mode) }));

const defaults = () => createRestaurantCatalogDefaults("Sable & Stone", "luxury");
const count = (markup: string, pattern: RegExp) => markup.match(pattern)?.length ?? 0;

function findElements(node: ReactNode, type: unknown, found: { props: Record<string, unknown> }[] = []) {
  if (Array.isArray(node)) node.forEach((child) => findElements(child, type, found));
  else if (isValidElement(node)) {
    const props = node.props as Record<string, unknown>;
    if (node.type === type) found.push({ props });
    findElements(props.children as ReactNode, type, found);
  }
  return found;
}

function dishTree(content: SharedWebsiteContentV1, path: string, mode: "preview" | "published") {
  const context = makeContext(content, path, mode);
  const runtime: RestaurantRuntime = { context, content, basePath: base, slug: "sable-stone", path, menu: content.modules.menu, imageUrl: (source) => source ?? undefined, go: () => undefined };
  return SableStoneDish({ kit: createSableStoneKit(runtime) });
}

test("/menu renders every category and item with links to their dish pages", () => {
  const content = defaults();
  const markup = render(content, "/menu");
  const categories = content.modules.menu!.categories;
  for (const category of categories) {
    assert.match(markup, new RegExp(`id="${category.id}"`));
    assert.match(markup, new RegExp(`>${category.name}</h2>`));
    for (const item of category.items) {
      assert.ok(markup.includes(`href="${base}/menu/${category.id}/${item.id}"`), `missing link for ${item.id}`);
      assert.ok(markup.includes(item.name.replaceAll("&", "&amp;")), `missing ${item.name}`);
    }
  }
  assert.match(markup, /3 sections <span aria-hidden="true">·<\/span> 5 dishes/u);
  assert.equal(count(markup, /<h1/gu), 1);
});

test("/menu shows all items of a 100-item category, long names and items without images", () => {
  const content = defaults();
  const longName = "An extraordinarily long dish name that keeps going well past any sensible length for a card";
  content.modules.menu!.categories[0]!.items = Array.from({ length: 100 }, (_, index) => ({ id: `item-${index}`, name: index === 0 ? longName : `Dish ${index}`, description: "x".repeat(500), price: index % 2 ? "ETB 450" : "12" }));
  const markup = render(content, "/menu");
  assert.equal(count(markup, /class="ss-menu-card"/gu), 100 + content.modules.menu!.categories.slice(1).reduce((total, category) => total + category.items.length, 0));
  assert.ok(markup.includes(longName));
  assert.ok(markup.includes("ss-plate--type"), "items without an image get the typographic plate");
});

test("the empty menu keeps the existing empty copy", () => {
  const content = defaults();
  content.modules.menu!.categories = [];
  const markup = render(content, "/menu");
  assert.ok(markup.includes("The menu is taking shape."));
  assert.ok(markup.includes("Our current menu will be here soon."));
  assert.ok(!markup.includes("ss-chipbar"));
});

test("the dish page renders name, category, description, formatted price and scoped reviews", () => {
  const content = defaults();
  const markup = render(content, "/menu/first-course/garden-tart");
  assert.match(markup, /<h1 id="ss-dish-title">Garden Tart<\/h1>/u);
  assert.ok(markup.includes("First Course"));
  assert.ok(markup.includes("Young vegetables, cultured cream, green herbs."));
  assert.ok(markup.includes("$18"));
  assert.ok(markup.includes(`href="${base}/menu#first-course"`), "breadcrumb links to the category on the menu");
  assert.equal(count(markup, /<h1/gu), 1);

  const published = findElements(dishTree(content, "/menu/first-course/garden-tart", "published"), PublicEngagement);
  assert.equal(published.length, 1);
  assert.equal(published[0]!.props.menuCategoryId, "first-course");
  assert.equal(published[0]!.props.menuItemId, "garden-tart");
  assert.equal(published[0]!.props.slug, "sable-stone");

  const preview = dishTree(content, "/menu/first-course/garden-tart", "preview");
  assert.equal(findElements(preview, PublicEngagement).length, 0);
  assert.equal(findElements(preview, PublicReviewsPreview).length, 1);
});

test("an unknown dish shows the fallback", () => {
  const markup = render(defaults(), "/menu/first-course/not-a-dish");
  assert.ok(markup.includes("That dish has left the menu."));
  assert.ok(markup.includes("See the current menu"));
});

test("the reviews band shows real testimonials and nothing invented without them", () => {
  const content = defaults();
  const empty = render(content, "/");
  assert.ok(empty.includes("ss-reviews--slim"));
  assert.ok(!empty.includes("ss-quote"));
  assert.ok(!empty.includes("★"), "no star ratings are rendered without rating data");

  content.modules.testimonials = { version: 1, items: [{ id: "t1", quote: "We stayed until closing.", author: "Hanna", attribution: "Regular" }] };
  const withQuotes = render(content, "/");
  assert.ok(withQuotes.includes("We stayed until closing."));
  assert.ok(withQuotes.includes("Hanna"));
  assert.ok(!withQuotes.includes("ss-reviews--slim"));
});

test("each route renders exactly one h1 and The Menu always links to /menu", () => {
  const content = defaults();
  for (const path of ["/", "/menu", "/about", "/gallery", "/team", "/contact", "/menu/after/honey-cream"]) {
    const markup = render(content, path);
    assert.equal(count(markup, /<h1/gu), 1, `h1 count on ${path}`);
    assert.ok(markup.includes(`href="${base}/menu"`), `menu link on ${path}`);
  }
});

test("the price helper keeps numeric prices in $, shows text as written and falls back when empty", () => {
  assert.equal(formatMenuPrice("18", "Market"), "$18");
  assert.equal(formatMenuPrice("12.50", "Market"), "$12.50");
  assert.equal(formatMenuPrice("ETB 450", "Market"), "ETB 450");
  assert.equal(formatMenuPrice("from 12", "Market"), "from 12");
  assert.equal(formatMenuPrice("", "Market price"), "Market price");
  assert.equal(formatMenuPrice(undefined, "Market"), "Market");
});

test("text on primary and accent fields stays readable for the new and black/gold palettes", () => {
  assert.equal(readableOn("#C42A1C", ["#F6ECDC", "#FFF8EE", "#241A15"]), "#FFF8EE");
  assert.equal(readableOn("#241A15", ["#F6ECDC", "#FFF8EE", "#241A15"]), "#FFF8EE");
  assert.equal(readableOn("#A77B42", ["#171513", "#211E1A", "#F3EBDD"]), "#171513");
  assert.equal(readableOn("#C6A56A", ["#171513", "#211E1A", "#F3EBDD"]), "#171513");
});

test("Good Company (restaurant-modern) keeps its own renderer, classes and defaults", () => {
  const content = createRestaurantCatalogDefaults("Good Company", "modern");
  const markup = renderToStaticMarkup(createElement(ContemporaryRestaurantRenderer, { context: makeContext(content, "/", "published", "restaurant-modern") }));
  assert.ok(markup.includes("restaurant-modern"));
  assert.ok(markup.includes("rm-"));
  assert.ok(!/\bss-/u.test(markup), "no Sable & Stone classes leak into Good Company");
  assert.deepEqual(createRestaurantAppearanceDefaults("modern"), {
    palette: { primary: "#E35E36", accent: "#D6EF61", background: "#F5F2EA", surface: "#FFFFFF", text: "#1C211D", mutedText: "#5D645E", border: "#D9DDD5" },
    typography: { headingFont: "Manrope", bodyFont: "DM Sans" },
    sectionSpacing: "standard",
  });
});
