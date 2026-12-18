import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_HOMEPAGE_CONTENT, LEGACY_HOMEPAGE_CONTENT_V1, migrateHomepageContent } from "@habesha/contracts";
import { imageSlots, moveItem, resetSection, samePage, sectionOfIssue, setAt, toWorking, validate } from "./editorModel";
import { uploadFileName, uploadPlan } from "./homepageEditorApi";

test("v1 content opens with every v2 field filled and is not reported as changed", () => {
  const v1 = migrateHomepageContent(LEGACY_HOMEPAGE_CONTENT_V1).content;
  const working = toWorking(v1);
  assert.equal(working.version, 2);
  assert.ok(working.trust && working.cta && working.categoryBand);
  assert.equal(working.featuredTemplates, undefined, "the Template Library's Featured marks keep applying until the editor names templates");
  assert.ok(samePage(working, v1));
  assert.ok(validate(working).ok);
});

test("edits are immutable, and validation names the section with the problem", () => {
  const working = toWorking(DEFAULT_HOMEPAGE_CONTENT);
  const edited = setAt(working, ["hero", "heading"], "");
  assert.equal(working.hero.heading, DEFAULT_HOMEPAGE_CONTENT.hero.heading);
  assert.ok(!samePage(edited, working));
  const { ok, issues } = validate(edited);
  assert.equal(ok, false);
  assert.ok(issues.has("hero.heading"));
  assert.equal(sectionOfIssue("hero.heading"), "hero");
  assert.equal(sectionOfIssue("hero.ctaHeading"), "cta");
  assert.equal(sectionOfIssue("featuredTemplates.0.label"), "templates");
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
});

test("resetting a section restores its design without touching other sections", () => {
  const working = setAt(setAt(toWorking(DEFAULT_HOMEPAGE_CONTENT), ["faq", "heading"], "Changed"), ["hero", "ctaHeading"], "Kept CTA");
  const reset = resetSection(setAt(working, ["hero", "heading"], "Changed hero"), "hero");
  assert.equal(reset.hero.heading, DEFAULT_HOMEPAGE_CONTENT.hero.heading);
  assert.equal(reset.hero.ctaHeading, "Kept CTA", "the call to action lives in hero.cta* and is reset with its own section");
  assert.equal(reset.faq.heading, "Changed");
});

test("every homepage image is listed with the section that shows it", () => {
  const working = setAt(toWorking(DEFAULT_HOMEPAGE_CONTENT), ["featuredTemplates"], [{ templateId: "cafe-heritage", cardImage: { src: "/media/0b9a0f1e-1d2c-4c3b-8a7d-112233445566", alt: "", decorative: true } }, { templateId: "butter-crumb" }]);
  const slots = imageSlots(working, (id) => `Name of ${id}`);
  assert.equal(slots.filter((slot) => slot.image).length, 13);
  assert.ok(slots.some((slot) => slot.section === "templates" && slot.label.includes("Name of cafe-heritage") && slot.image));
  assert.ok(slots.some((slot) => slot.section === "templates" && slot.optional && !slot.image));
});

test("uploads convert WebP and scale large images, and keep small JPEG and PNG files as they are", () => {
  assert.deepEqual(uploadPlan({ type: "image/png", size: 1000 }, { width: 800, height: 600 }), { redraw: false, type: "image/png", width: 800, height: 600 });
  assert.deepEqual(uploadPlan({ type: "image/webp", size: 1000 }, { width: 800, height: 600 }), { redraw: false, type: "image/webp", width: 800, height: 600 });
  assert.equal(uploadPlan({ type: "image/webp", size: 1000 }, { width: 4800, height: 2400 }).type, "image/jpeg");
  assert.deepEqual(uploadPlan({ type: "image/jpeg", size: 1000 }, { width: 4800, height: 2400 }), { redraw: true, type: "image/jpeg", width: 2400, height: 1200 });
  assert.equal(uploadFileName("photo.webp", "image/jpeg"), "photo.jpg");
});

test("a featured template that is hidden or archived never reaches the public carousel", async () => {
  const { resolveFeaturedCards } = await import("@/features/marketing/home/featuredTemplates");
  const { publicGalleryTemplates } = await import("@/templates/templatePreviewCatalog");
  const [visible, hidden] = publicGalleryTemplates;
  assert.ok(visible && hidden);
  const cards = resolveFeaturedCards({ featuredTemplates: [{ templateId: hidden.id }, { templateId: visible.id, label: "Shown" }] }, [visible], undefined);
  assert.deepEqual(cards?.map((card) => [card.template.id, card.label]), [[visible.id, "Shown"]]);
  assert.equal(resolveFeaturedCards({ featuredTemplates: [{ templateId: visible.id }] }, undefined, undefined), undefined, "nothing is shown until visibility is known");
});

test("every showcase screenshot exists, matches a catalog template, and comes in desktop and mobile", async () => {
  const { existsSync, readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { templateScreenshot, templatesWithScreenshot } = await import("@/features/marketing/home/homeAssets");
  const { publicGalleryTemplates } = await import("@/templates/templatePreviewCatalog");
  const catalogIds = new Set(publicGalleryTemplates.map((template) => template.id));
  const jpegSize = (bytes: Buffer) => {
    for (let i = 2; i < bytes.length;) {
      const marker = bytes[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xc2) return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
      i += 2 + bytes.readUInt16BE(i + 2);
    }
    return undefined;
  };
  for (const kind of ["desktop", "mobile"] as const) {
    for (const id of templatesWithScreenshot(kind)) {
      assert.ok(catalogIds.has(id), `${id} is a catalog template`);
      const shot = templateScreenshot(id, kind)!;
      const file = fileURLToPath(new URL(`../../../../public${shot.src}`, import.meta.url));
      assert.ok(existsSync(file), `${shot.src} exists`);
      assert.deepEqual(jpegSize(readFileSync(file)), { width: shot.width, height: shot.height }, `${shot.src} has the declared size`);
    }
  }
  for (const id of ["cafe-urban", "cafe-heritage", "butter-crumb", "restaurant-heritage", "restaurant-modern", "personal-portfolio", "personal-brand", "ecommerce-brutalist"]) {
    assert.ok(templateScreenshot(id, "desktop") && templateScreenshot(id, "mobile"), `${id} has desktop and mobile screenshots`);
  }
});
