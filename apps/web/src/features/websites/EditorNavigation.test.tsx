import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { EditorNavigation } from "./EditorNavigation.js";
import { PageEditorPanel } from "./PageEditorPanel.js";
import { addPageContentSection, getAvailableBuilderSectionTypes, toggleExpandedPage } from "./websiteBuilderModel.js";

const makeContent = () => {
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "nav-cafe", businessName: "Navigation Cafe", description: "Coffee and food." })));
  content.pages.push({ id: "story", slug: "our-story", title: "Our story", navLabel: "Story", visibleInNavigation: true, publiclyAccessible: true, sections: [{ id: "details", title: "Details", body: "A short story.", visible: true }, { id: "history", title: "History", body: "A longer history.", visible: true }] });
  content.navigation.push(
    { id: "nav-story", label: "Story", destinationType: "page", pageId: "story", visible: true, order: content.navigation.length },
    { id: "nav-details", label: "Details", destinationType: "section", pageId: "story", sectionId: "details", visible: true, order: content.navigation.length + 1 },
    { id: "nav-history", label: "History", destinationType: "section", pageId: "story", sectionId: "history", visible: true, order: content.navigation.length + 2 },
  );
  return content;
};

const renderNavigation = (options: { selectedSectionId?: string; toolPage?: "seo" | "settings" | "images" | "appearance" | "templates"; canCreatePages?: boolean } = {}) => renderToStaticMarkup(createElement(EditorNavigation, {
  content: makeContent(), selectedSectionId: options.selectedSectionId ?? "home", toolPage: options.toolPage,
  selectedPageId: "home", onSelectPage: () => undefined, onCreatePage: () => undefined, canCreatePages: options.canCreatePages,
  onSelectHome: () => undefined, onSelectHomeSection: () => undefined, onSelectMenu: () => undefined,
  onSelectTool: () => undefined,
}));

test("editor navigation groups Home sections, Menu, settings, and Design", () => {
  const html = renderNavigation();
  assert.ok(html.includes(">Content</h2>"));
  assert.ok(!html.includes(">Pages</h2>"));
  assert.ok(!html.includes("Website Structure"), "site identity and its public link live in the shared workspace header");
  assert.ok(html.includes(">Home</span>"));
  assert.ok(html.includes(">Hero</span>"));
  assert.ok(html.includes(">Menu</span>"));
  assert.ok(html.includes(">Featured Menu Items</span>"));
  assert.ok(html.includes(">About</span>"));
  assert.ok(html.includes(">Gallery</span>"));
  assert.ok(html.includes(">Contact</span>"));
  assert.ok(html.includes(">SEO &amp; Social</span>"));
  assert.ok(html.includes(">Website Details</span>"));
  assert.ok(html.includes(">Appearance &amp; Setup</h2>"));
  assert.ok(!html.includes("Products"));
  assert.ok(!html.includes(">Templates</button>"));
  assert.ok(!html.includes(">Colors &amp; typography</button>"));
  assert.ok(!html.includes(">Our story</button>"));
  assert.equal((html.match(/>Menu<\/span>/gu) ?? []).length, 1);
  assert.equal((html.match(/>Contact<\/span>/gu) ?? []).length, 1, "Contact remains selectable as a Home section");
  assert.ok(html.includes(">Image Library</span>"));
  assert.ok(html.includes('aria-label="Website builder navigation"'));
  assert.ok(html.includes("gap-2.5"));
  assert.ok(html.includes("min-w-0 flex-1"), "navigation labels can shrink within their available width");
  assert.ok(html.includes("ml-4 space-y-1 border-l"), "Home section links stay visually nested beneath Home");
});

test("custom pages are not exposed in the editor navigation", () => {
  const html = renderNavigation({ canCreatePages: false });
  assert.ok(!html.includes("Custom pages are locked on this plan"));
  assert.ok(!html.includes("Our story"), "custom pages are not shown in the editor navigation");
  assert.ok(!html.includes("Create custom page"));
});

test("page-level and focused section destinations open their corresponding editing fields", () => {
  const content = makeContent();
  const pageEditor = (selectedId: string, focusedSectionId?: string) => renderToStaticMarkup(createElement(PageEditorPanel, {
    content, selectedId, focusedSectionId, onChange: () => undefined, onDelete: () => undefined, onSectionRemoved: () => undefined,
  }));
  const pageMarkup = pageEditor("home");
  assert.ok(pageMarkup.includes("Page title"));
  assert.ok(pageMarkup.includes("Sections on Home"));
  assert.ok(pageMarkup.includes("Move Menu up"));
  const sectionMarkup = pageEditor("story", "details");
  assert.ok(sectionMarkup.includes("Section heading"));
  assert.ok(sectionMarkup.includes(">Details</span>"));
  assert.ok(!sectionMarkup.includes(">History</span>"));
  assert.ok(sectionMarkup.includes("Section content"));
});

test("home expansion state is independent and selected destinations are marked active", () => {
  const collapsed = toggleExpandedPage(new Set(["home"]), "home");
  assert.equal(collapsed.has("home"), false);
  const expanded = toggleExpandedPage(collapsed, "home");
  assert.equal(expanded.has("home"), true);
  assert.equal(collapsed.has("home"), false, "toggling returns a new set without mutating the prior state");

  const html = renderNavigation({ selectedSectionId: "menu" });
  assert.ok(html.includes('aria-current="page"'));
  assert.ok(html.includes(">Menu</span>"));
  assert.ok(html.includes('aria-expanded="true"'));
});

test("Add section choices omit existing standard Home sections and retain custom content", () => {
  const available = getAvailableBuilderSectionTypes([
    { id: "home", type: "home", title: "Home", navLabel: "Home", visible: true },
    { id: "menu", type: "menu", title: "Menu", navLabel: "Menu", visible: true },
  ]);
  assert.deepEqual(available, ["about", "gallery", "contact", "faq", "custom"]);
});

test("Add section creates a generic section and navigation entry on the selected non-Home page", () => {
  const content = makeContent();
  const added = addPageContentSection(content, "story", "section-extra");
  assert.equal(added?.pages.find((page) => page.id === "story")?.sections.at(-1)?.id, "section-extra");
  assert.deepEqual(added?.navigation.at(-1), { id: "nav-section-extra", label: "New section", destinationType: "section", pageId: "story", sectionId: "section-extra", visible: true, order: content.navigation.length });
  assert.equal(content.pages.find((page) => page.id === "story")?.sections.length, 2, "the source content remains unchanged");
  assert.equal(addPageContentSection(content, "story", "details"), undefined, "duplicate section IDs are rejected");
  assert.equal(addPageContentSection(content, "home", "section-extra"), undefined, "Home uses its existing typed presentation sections");
});
