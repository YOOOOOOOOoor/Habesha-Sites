import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CafeMenuCategorySchema, CafeMenuItemSchema, CafeWebsiteContentV2Schema, createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { MenuEditorPanel } from "./MenuEditorPanel";
import { addMenuCategory, addMenuItem, moveArrayItem } from "./websiteBuilderModel";

const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "menu-test", businessName: "Menu Test", description: "Coffee and lunch." })));
const render = (menu: NonNullable<typeof content.menu>) => renderToStaticMarkup(createElement(MenuEditorPanel, { menu, websiteId: "website-1", media: [], uploading: false, itemUsage: 0, itemLimit: null, categoryUsage: 0, categoryLimit: null, onUpload: () => undefined, onEditItem: () => undefined, onAddItem: () => undefined, onEditCategory: () => undefined, onAddCategory: () => undefined, onChange: () => undefined }));

test("menu overview presents categories, items, prices, featured status and item controls", () => {
  const html = render({ title: "Our menu", categories: [{ id: "coffee", name: "Coffee", description: "Freshly brewed", items: [{ id: "latte", name: "Latte", description: "Espresso with milk", price: { amount: 140, currency: "ETB" }, featured: true, imageUrl: "https://example.test/latte.jpg", imageAlt: "A latte" }] }] });
  for (const label of ["Menu categories", "Coffee", "Freshly brewed", "Latte", "140", "ETB", "Featured", "Edit", "Add category", "Add Item to Coffee"]) assert.ok(html.includes(label), `expected menu to show ${label}`);
  assert.ok(html.includes("aria-expanded=\"true\""));
  assert.ok(html.includes("Move Coffee up"));
});

test("empty menu and empty category provide clear next actions", () => {
  const empty = render({ title: "Our menu", categories: [] });
  assert.ok(empty.includes("No menu categories yet"));
  assert.ok(empty.includes("Add your first category"));
  const noItems = render({ title: "Our menu", categories: [{ id: "food", name: "Food", items: [] }] });
  assert.ok(noItems.includes("No items in this category yet."));
  assert.ok(noItems.includes("Add an item"));
});

test("category and item schemas enforce names, descriptions, image alt text and contract price bounds", () => {
  assert.equal(CafeMenuCategorySchema.safeParse({ id: "coffee", name: "Coffee", items: [] }).success, true);
  assert.equal(CafeMenuCategorySchema.safeParse({ id: "coffee", name: "   ", items: [] }).success, false);
  const valid = { id: "latte", name: "Latte", price: { amount: 140.5, currency: "ETB" }, featured: false };
  assert.equal(CafeMenuItemSchema.safeParse(valid).success, true);
  assert.equal(CafeMenuItemSchema.safeParse({ ...valid, price: { amount: -1, currency: "ETB" } }).success, false);
  assert.equal(CafeMenuItemSchema.safeParse({ ...valid, imageUrl: "https://example.test/latte.jpg" }).success, false);
});

test("menu operations retain category relationships, IDs, and existing order behavior", () => {
  const draft = CafeWebsiteContentV2Schema.parse(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "ops-test", businessName: "Operations", description: "Menu operations." })));
  draft.menu!.categories = [];
  addMenuCategory(draft, "coffee", "Coffee");
  addMenuCategory(draft, "food", "Food");
  assert.equal(addMenuItem(draft, "coffee", "latte", "Latte"), true);
  assert.equal(addMenuItem(draft, "unknown", "orphan"), false);
  draft.menu!.categories = moveArrayItem(draft.menu!.categories, 0, 1);
  assert.deepEqual(draft.menu!.categories.map(({ id }) => id), ["food", "coffee"]);
  assert.equal(draft.menu!.categories[1]!.items[0]!.id, "latte");
});
