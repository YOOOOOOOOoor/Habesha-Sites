import assert from "node:assert/strict";
import test from "node:test";
import { createInitialCafeWebsiteContent, upgradeCafeWebsiteContent } from "@habesha/contracts";
import { addBuilderSection, addFaqQuestion, addMenuCategory, addMenuItem, getEditorPreviewPath, moveArrayItem, removeBuilderSection } from "./websiteBuilderModel.js";

const initial = () => {
  const content = createInitialCafeWebsiteContent({ slug: "builder-cafe", businessName: "Builder Cafe", description: "Coffee and food." });
  content.menu = { title: "Our menu", categories: [] };
  content.about = undefined; content.gallery = undefined; content.contact = undefined;
  content.presentation.visibleSections = { hero: true, menu: true, about: false, gallery: false, contact: false };
  return upgradeCafeWebsiteContent(content);
};

test("section creation is explicit, sections have stable IDs, and removal retains authored content", () => {
  const content = initial();
  const withAbout = addBuilderSection(content, "about", "about");
  assert.equal(withAbout.presentation.sections.some((section) => section.id === "about"), true);
  assert.equal(content.about, undefined);
  withAbout.about!.story = "Founded in Addis Ababa.";
  const withoutAbout = removeBuilderSection(withAbout, "about");
  assert.equal(withoutAbout.presentation.sections.some((section) => section.id === "about"), false);
  assert.equal(withoutAbout.about?.story, "Founded in Addis Ababa.");
});

test("FAQ and custom sections can be added with independent navigation labels", () => {
  const content = addBuilderSection(initial(), "faq", "faq");
  addFaqQuestion(content, "q-one");
  content.faq!.questions[0] = { id: "q-one", question: "Do you roast coffee?", answer: "Yes, every week." };
  const custom = addBuilderSection(content, "custom", "story-extra");
  custom.customSections![0]!.title = "Our sourcing";
  custom.customSections![0]!.navLabel = "Sourcing";
  const descriptor = custom.presentation.sections.find((section) => section.id === "story-extra");
  assert.equal(custom.faq?.questions[0]?.answer, "Yes, every week.");
  assert.equal(descriptor?.navLabel, "New section");
  assert.equal(custom.customSections?.[0]?.navLabel, "Sourcing");
});

test("menu category and item creation stay scoped to the selected category and preserve order", () => {
  const content = initial();
  addMenuCategory(content, "coffee", "Coffee");
  addMenuCategory(content, "food", "Food");
  assert.equal(addMenuItem(content, "coffee", "bunna"), true);
  assert.equal(addMenuItem(content, "missing", "orphan"), false);
  content.menu!.categories = moveArrayItem(content.menu!.categories, 1, 0);
  assert.deepEqual(content.menu!.categories.map((category) => category.id), ["food", "coffee"]);
  assert.equal(content.menu!.categories[1]?.items[0]?.id, "bunna");
  assert.equal(content.menu!.categories[0]?.items.length, 0);
});

test("unnamed menu categories use a neutral editor label instead of a homepage placeholder", () => {
  const content = initial();
  addMenuCategory(content, "category-one");
  assert.equal(content.menu?.categories[0]?.name, "Untitled category");
});

test("editor preview route can render before website data has loaded", () => {
  assert.equal(getEditorPreviewPath(""), "/");
  assert.equal(getEditorPreviewPath("", "products"), "/products");
  assert.equal(getEditorPreviewPath("http://localhost:5173/site/luna-cafe", "products"), "/site/luna-cafe/products");
  assert.equal(getEditorPreviewPath("http://localhost:5173/site/luna-cafe", "menu"), "/site/luna-cafe/menu");
  assert.equal(getEditorPreviewPath("http://localhost:5173/site/luna-cafe", "pages", "our-story"), "/site/luna-cafe/our-story");
});
