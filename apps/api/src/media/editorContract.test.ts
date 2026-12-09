import assert from "node:assert/strict";
import { test } from "node:test";
import { CafeWebsiteEditorContentSchema, createInitialCafeWebsiteContent } from "@habesha/contracts";

test("editor requires content for visible menu, about, gallery, and contact sections", () => {
  const base = createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and lunch." });
  base.presentation.visibleSections = { hero: true, menu: true, about: true, gallery: true, contact: true };
  assert.equal(CafeWebsiteEditorContentSchema.safeParse(base).success, false);
  const complete = structuredClone(base);
  complete.menu!.categories.push({ id: "coffee", name: "Coffee", items: [] });
  complete.presentation.visibleSections.about = false;
  complete.presentation.visibleSections.gallery = false;
  complete.presentation.visibleSections.contact = false;
  assert.equal(CafeWebsiteEditorContentSchema.safeParse(complete).success, true);
  complete.presentation.visibleSections.contact = true;
  complete.contact = {};
  assert.equal(CafeWebsiteEditorContentSchema.safeParse(complete).success, false);
});

test("editor accepts owned-media URL shape while disallowing arbitrary local paths", () => {
  const content = createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and lunch." });
  content.presentation.visibleSections.menu = true;
  content.hero.imageUrl = "/media/1740b4d1-05c6-4bfc-9a17-d856f9ac59f2";
  assert.equal(CafeWebsiteEditorContentSchema.safeParse(content).success, false, "visible sections still need menu content");
  content.menu!.categories.push({ id: "coffee", name: "Coffee", items: [] });
  assert.equal(CafeWebsiteEditorContentSchema.safeParse(content).success, true);
  content.hero.imageUrl = "/media/../../outside";
  assert.equal(CafeWebsiteEditorContentSchema.safeParse(content).success, false);
});
