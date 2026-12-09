import assert from "node:assert/strict";
import { test } from "node:test";
import { CafeWebsiteContentSchema, CafeWebsiteContentV2Schema, CafeWebsiteContentV3Schema, ProductInputSchema, createInitialCafeSampleContent, createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "../src/cafeTemplate.js";
import { createInitialWebsiteTemplateContent } from "../src/templateRegistry.js";

const valid = {
  templateId: "cafe",
  templateVersion: "1",
  slug: "luna-cafe",
  businessName: "Luna Cafe",
  description: "Coffee and injera.",
  seo: { title: "Luna Cafe", description: "Coffee and injera." },
  hero: { title: "Luna Cafe", description: "Coffee and injera." },
  presentation: { visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true }, theme: "forest-cream" },
};

test("cafe contract accepts the supported identifier and optional sections", () => {
  const parsed = CafeWebsiteContentSchema.parse(valid);
  assert.equal(parsed.templateId, "cafe");
  assert.equal(parsed.templateVersion, "1");
  assert.equal(parsed.menu, undefined);
  assert.equal(parsed.gallery, undefined);
});

test("cafe contact map coordinates are numeric, bounded, and optional", () => {
  const withMap = { ...valid, contact: { mapEnabled: true, mapAddress: "Addis Ababa", mapCoordinates: { latitude: 8.996830, longitude: 38.762330 } } };
  assert.equal(CafeWebsiteContentSchema.safeParse(withMap).success, true);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, contact: { mapEnabled: true, mapCoordinates: { latitude: "8.996830", longitude: 38.762330 } } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, contact: { mapCoordinates: { latitude: 91, longitude: 38.762330 } } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, contact: { phone: "+251911000000" } }).success, true);
});

test("cafe contract rejects unsupported versions and arbitrary fields", () => {
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, templateVersion: "2" }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, script: "alert(1)" }).success, false);
});

test("menu prices require a nonnegative numeric amount and supported ISO currency code", () => {
  const menu = { title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Espresso", price: { amount: 120, currency: "ETB" } }] }] };
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, menu }).success, true);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, menu: { ...menu, categories: [{ ...menu.categories[0], items: [{ ...menu.categories[0].items[0], price: { amount: -1, currency: "ETB" } }] }] } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, menu: { ...menu, categories: [{ ...menu.categories[0], items: [{ ...menu.categories[0].items[0], price: { amount: 10, currency: "ETB!" } }] }] } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, menu: { ...menu, categories: [{ ...menu.categories[0], items: [{ ...menu.categories[0].items[0], price: { amount: 10, currency: "ZZZ" } }] }] } }).success, false);
});

test("gallery requires valid HTTP URLs and descriptive alt text", () => {
  const gallery = { title: "Gallery", images: [{ id: "room", imageUrl: "https://example.test/room.jpg", alt: "Sunlit cafe tables" }] };
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, gallery }).success, true);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, gallery: { ...gallery, images: [{ ...gallery.images[0], imageUrl: "javascript:alert(1)" }] } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, gallery: { ...gallery, images: [{ id: "room", imageUrl: "https://example.test/room.jpg", alt: "" }] } }).success, false);
});

test("images accept same-origin public assets and HTTP URLs but reject paths outside assets", () => {
  const localHero = { ...valid, hero: { ...valid.hero, imageUrl: "/assets/ethiopian-coffee-ceremony.webp", imageAlt: "Ethiopian coffee ceremony", imagePosition: "center 55%" } };
  assert.equal(CafeWebsiteContentSchema.safeParse(localHero).success, true);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...localHero, hero: { ...localHero.hero, imageUrl: "/assets/../private.jpg" } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...localHero, hero: { ...localHero.hero, imageUrl: "//example.test/photo.jpg" } }).success, false);
});

test("contact, social links, and opening-hours values are validated", () => {
  const contact = { phone: "+251911000000", email: "hello@example.test", socialLinks: [{ label: "Instagram", url: "https://instagram.com/example" }], openingHours: [{ day: "monday", opensAt: "08:00", closesAt: "17:00" }] };
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, contact }).success, true);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, contact: { ...contact, socialLinks: [{ label: "Link", url: "javascript:alert(1)" }] } }).success, false);
  assert.equal(CafeWebsiteContentSchema.safeParse({ ...valid, contact: { ...contact, openingHours: [{ day: "monday", closed: false }] } }).success, false);
});

test("legacy first-version initial cafe content stays unchanged", () => {
  const content = createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." });
  assert.equal(content.templateId, "cafe");
  assert.equal(content.templateVersion, "1");
  assert.equal(content.businessName, "Luna Cafe");
  assert.equal(content.hero.title, "Luna Cafe");
  assert.equal(content.hero.description, "Coffee and injera.");
  assert.deepEqual(content.menu?.categories, []);
  assert.equal(content.featuredMenu.enabled, true);
  assert.equal(content.about?.story, "");
  assert.deepEqual(content.gallery?.images, []);
  assert.deepEqual(content.contact, {});
  assert.deepEqual(content.presentation.visibleSections, { hero: true, menu: false, about: false, gallery: false, contact: false });
});

test("new cafe sample fixture contains complete sample content and uses the requested brand", () => {
  const content = createInitialCafeSampleContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." });
  assert.equal(content.businessName, "Luna Cafe");
  assert.equal(content.slug, "luna-cafe");
  assert.match(content.about?.story ?? "", /^Luna Cafe began/u);
  assert.equal(content.gallery?.title, "Inside Luna Cafe");
  assert.equal(content.menu?.categories.length, 3);
  assert.deepEqual(content.menu?.categories.map((category) => [category.name, category.type]), [
    ["Coffee & Tea", "drinks"],
    ["Breakfast & Bakery", "food"],
    ["Light Bites", "food"],
  ]);
  assert.deepEqual(content.menu?.categories.map((category) => category.items.map((item) => item.id)), [
    ["traditional-jebena-buna", "cardamom-spiced-macchiato", "gedeb-washed-pour-over", "shai-beshenna"],
    ["honey-niter-kibbeh-chechebsa", "toasted-sesame-honey-twist"],
    [],
  ]);
  assert.deepEqual(content.menu?.categories.flatMap((category) => category.items.filter((item) => item.featured).map((item) => item.name)), ["Traditional Jebena Buna", "Cardamom Spiced Macchiato", "Honey & Niter Kibbeh Chechebsa"]);
  assert.equal(content.gallery?.images.length, 3);
  assert.equal(content.contact?.phone, "+1 202 555 0100");
});

test("new optional content fields default safely when reading legacy snapshots", () => {
  const legacy = CafeWebsiteContentSchema.parse(valid);
  assert.deepEqual(legacy.featuredMenu, { enabled: true, title: "Featured menu items" });
  assert.equal(legacy.hero.supportingNote, undefined);
  const v2 = upgradeCafeWebsiteContent(legacy);
  assert.deepEqual(v2.featuredMenu, { enabled: true, title: "Featured menu items" });
  const v3 = upgradeCafeWebsiteContentV2(v2);
  assert.deepEqual(v3.featuredMenu, { enabled: true, title: "Featured menu items" });
});

test("v2 upgrade preserves legacy content while adding appearance and ordered section defaults", () => {
  const legacy = CafeWebsiteContentSchema.parse({ ...valid, menu: { title: "Our menu", categories: [] }, presentation: { visibleSections: { hero: true, menu: true, about: false, gallery: false, contact: false }, theme: "forest-cream" } });
  legacy.menu!.categories.push({ id: "coffee", name: "Coffee", items: [{ id: "bunna", name: "Bunna", price: { amount: 70, currency: "ETB" }, featured: false }] });
  const upgraded = upgradeCafeWebsiteContent(legacy);
  assert.equal(upgraded.templateVersion, "2");
  assert.equal(upgraded.menu?.categories[0]?.items[0]?.name, "Bunna");
  assert.deepEqual(upgraded.presentation.sections.map((section) => section.id), ["home", "menu"]);
  assert.equal(upgraded.presentation.palette, "forest-cream");
  assert.equal(CafeWebsiteContentV2Schema.safeParse(upgraded).success, true);
  assert.equal(legacy.templateVersion, "1");
});

test("v2 contract validates FAQ, custom sections, curated palettes, editable brand colors and appearance preferences", () => {
  const legacy = createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." });
  const upgraded = upgradeCafeWebsiteContent(legacy);
  upgraded.faq = { title: "Questions", questions: [{ id: "q-1", question: "Do you roast coffee?", answer: "Weekly." }] };
  upgraded.customSections = [{ id: "sourcing", title: "Our sourcing", navLabel: "Sourcing", body: "Local farms." }];
  upgraded.presentation.sections.push(
    { id: "faq", type: "faq", title: "Questions", navLabel: "FAQs", visible: true },
    { id: "sourcing", type: "custom", title: "Our sourcing", navLabel: "Sourcing", visible: true },
  );
  upgraded.presentation.palette = "ocean-stone";
  upgraded.presentation.mode = "dark";
  upgraded.presentation.font = "elegant-serif";
  upgraded.presentation.brandColors = { primary: "#234638", secondary: "#756044", background: "#F3EFE5", text: "#252B27" };
  assert.equal(CafeWebsiteContentV2Schema.safeParse(upgraded).success, true);
  assert.equal(CafeWebsiteContentV2Schema.safeParse({ ...upgraded, presentation: { ...upgraded.presentation, palette: "terracotta-linen", font: "refined-hospitality" } }).success, true);
  assert.equal(CafeWebsiteContentV2Schema.safeParse({ ...upgraded, presentation: { ...upgraded.presentation, brandColors: { ...upgraded.presentation.brandColors, primary: "red" } } }).success, false);
  assert.equal(CafeWebsiteContentV2Schema.safeParse({ ...upgraded, presentation: { ...upgraded.presentation, sections: [...upgraded.presentation.sections, upgraded.presentation.sections[0]] } }).success, false);
  assert.equal(CafeWebsiteContentV2Schema.safeParse({ ...upgraded, templateVersion: "1" }).success, false);
});

test("v3 upgrade preserves existing sections, adds mandatory products, and keeps legacy records untouched", () => {
  const legacy = upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." }));
  legacy.presentation.sections.push({ id: "faq", type: "faq", title: "Questions", navLabel: "FAQs", visible: true });
  legacy.faq = { title: "Questions", questions: [{ id: "hours", question: "When are you open?", answer: "Daily." }] };
  const upgraded = upgradeCafeWebsiteContentV2(legacy);
  assert.equal(upgraded.templateVersion, "3");
  assert.equal(upgraded.pages[0]?.slug, "");
  assert.equal(upgraded.pages[0]?.sections.some((section) => section.id === "faq"), true);
  assert.equal(upgraded.navigation.some((item) => item.sectionId === "faq"), true);
  assert.equal(upgraded.productCatalog.showInNavigation, true);
  assert.deepEqual(upgraded.productCatalog.products, []);
  assert.equal(legacy.templateVersion, "2");
  assert.equal(CafeWebsiteContentV3Schema.safeParse(upgraded).success, true);
});

test("v3 reserves platform routes and validates sale prices and initial catalog availability", () => {
  const created = createInitialWebsiteTemplateContent("cafe", "3", { slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." }).content as any;
  assert.equal(created.productCatalog.showFeaturedOnHome, true);
  assert.equal(created.businessName, "Luna Cafe");
  assert.equal(created.menu.categories.length, 3);
  assert.equal(created.gallery.images.length, 3);
  assert.equal(created.presentation.sections.find((section: { type: string }) => section.type === "contact")?.title, "Visit & Hours");
  assert.equal(created.slug, "luna-cafe");
  assert.equal(CafeWebsiteContentV3Schema.safeParse({ ...created, pages: [...created.pages, { id: "admin", slug: "admin", title: "Admin", navLabel: "Admin", visibleInNavigation: true, publiclyAccessible: true, sections: [] }] }).success, false);
  const badPrice = { slug: "coffee", name: "Coffee", shortDescription: "", description: "", price: "10", salePrice: "10", categoryId: null, images: [{ id: "00000000-0000-4000-8000-000000000001", imageUrl: "https://example.test/coffee.jpg", alt: "Coffee" }], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "draft" };
  assert.equal(ProductInputSchema.safeParse(badPrice).success, false);
  const home = created.pages.find((page: {id:string}) => page.id === "home");
  const pageSeo = { title: "Home search title", description: "A concise page summary.", socialTitle: "A social title", socialDescription: "A social summary.", canonicalUrl: "https://example.test/site/luna-cafe", openGraphImageUrl: "/assets/share.jpg" };
  assert.equal(CafeWebsiteContentV3Schema.safeParse({ ...created, pages: created.pages.map((page: {id:string}) => page.id === "home" ? { ...page, seo: pageSeo } : page) }).success, true);
  assert.equal(CafeWebsiteContentV3Schema.safeParse({ ...created, pages: created.pages.map((page: {id:string}) => page.id === "home" ? { ...page, seo: { title: "x".repeat(121) } } : page) }).success, false);
  assert.ok(home);
});
