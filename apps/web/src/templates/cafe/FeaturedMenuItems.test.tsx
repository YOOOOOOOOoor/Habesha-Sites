import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CafeWebsiteAnyContent } from "@habesha/contracts";
import { FeaturedMenuItems } from "./FeaturedMenuItems";

type Menu = NonNullable<CafeWebsiteAnyContent["menu"]>;
const render = (menu?: Menu, basePath = "/site/luna-cafe", settings: { enabled: boolean; title: string; intro?: string } = { enabled: true, title: "Featured menu items" }) => renderToStaticMarkup(createElement(FeaturedMenuItems, { menu, settings, basePath }));

test("featured menu section shows only items marked Featured", () => {
  const html = render({ title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [
    { id: "featured-latte", name: "House latte", description: "Espresso with steamed milk.", price: { amount: 160, currency: "ETB" }, featured: true },
    { id: "regular-tea", name: "Black tea", price: { amount: 45, currency: "ETB" }, featured: false },
  ] }] });
  assert.match(html, /Featured menu items/u);
  assert.match(html, /House latte/u);
  assert.match(html, /Espresso with steamed milk\./u);
  assert.match(html, /Featured/u);
  assert.doesNotMatch(html, /Black tea/u);
  assert.match(html, /ETB/u);
  assert.match(html, /160\.00/u);
});

test("featured section and cards disappear completely when there are no featured menu items", () => {
  const html = render({ title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "tea", name: "Tea", price: { amount: 45, currency: "ETB" }, featured: false }] }] });
  assert.equal(html, "");
});

test("featured section settings control its visibility and copy", () => {
  const menu = { title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "latte", name: "House latte", price: { amount: 160, currency: "ETB" }, featured: true }] }] };
  assert.equal(render(menu, "/site/luna-cafe", { enabled: false, title: "House favorites" }), "");
  const html = render(menu, "/site/luna-cafe", { enabled: true, title: "House favorites", intro: "Roasted fresh each morning." });
  assert.match(html, /House favorites/u);
  assert.match(html, /Roasted fresh each morning\./u);
});

test("missing item images and optional descriptions render safe fallbacks", () => {
  const html = render({ title: "Menu", categories: [{ id: "food", name: "Breakfast", items: [{ id: "injera", name: "Injera breakfast", price: { amount: 220, currency: "ETB" }, featured: true }] }] });
  assert.match(html, /No image available/u);
  assert.match(html, /Injera breakfast/u);
  assert.doesNotMatch(html, /undefined|null/u);
});

test("image, descriptive text, prices, and stable item IDs are used from the existing menu item", () => {
  const html = render({ title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "house-coffee-id", name: "House coffee", description: "Freshly roasted.", price: { amount: 80, currency: "ETB" }, imageUrl: "/media/coffee-asset", imageAlt: "Pour-over coffee", featured: true }] }] });
  assert.match(html, /src="\/media\/coffee-asset"/u);
  assert.match(html, /alt="Pour-over coffee"/u);
  assert.match(html, /Freshly roasted\./u);
  assert.match(html, /href="\/site\/luna-cafe\/menu\/coffee\/house-coffee-id"/u);
  assert.doesNotMatch(html, /href="[^"]*\[[^"]*\]/u);
});

test("repeated item IDs across categories produce distinct detail links", () => {
  const html = render({ title: "Menu", categories: [
    { id: "coffee", name: "Coffee", items: [{ id: "shared-id", name: "Coffee special", price: { amount: 100, currency: "ETB" }, featured: true }] },
    { id: "food", name: "Food", items: [{ id: "shared-id", name: "Food special", price: { amount: 120, currency: "ETB" }, featured: true }] },
  ] });
  assert.match(html, /href="\/site\/luna-cafe\/menu\/coffee\/shared-id"/u);
  assert.match(html, /href="\/site\/luna-cafe\/menu\/food\/shared-id"/u);
  assert.match(html, /Coffee special/u);
  assert.match(html, /Food special/u);
});

test("full menu link targets the planned menu route using the current website slug", () => {
  const html = render({ title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Espresso", price: { amount: 90, currency: "ETB" }, featured: true }] }] }, "/site/addis-roasters");
  assert.match(html, /href="\/site\/addis-roasters\/menu"/u);
  assert.doesNotMatch(html, /href="#menu"/u);
  assert.doesNotMatch(html, /\/products/u);
});

test("the preview follows whichever draft snapshot it receives and hides unfeatured items", () => {
  const draft = { title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Draft espresso", price: { amount: 90, currency: "ETB" }, featured: true }] }] };
  const published = structuredClone(draft);
  published.categories[0]!.items[0]!.featured = false;
  assert.match(render(draft), /Draft espresso/u);
  assert.equal(render(published), "");
});
