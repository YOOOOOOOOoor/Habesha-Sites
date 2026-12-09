import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CafeWebsiteContentSchema, createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { getTemplate, listCafePresentationTemplates, listTemplates, parseTemplateContent } from "./registry";

const content = CafeWebsiteContentSchema.parse({
  templateId: "cafe", templateVersion: "1", slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe.",
  seo: { title: "Luna Cafe", description: "A neighborhood cafe." },
  hero: { title: "Luna Cafe", description: "A neighborhood cafe." },
  menu: { title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Espresso", description: "A short, rich coffee.", price: { amount: 120, currency: "ETB" }, featured: true }] }] },
  about: { title: "Our story", story: "A welcoming place for the neighborhood." },
  gallery: { title: "Gallery", images: [{ id: "room", imageUrl: "https://example.test/room.jpg", alt: "Sunlit cafe tables" }] },
  contact: { phone: "+251911000000", address: { locality: "Addis Ababa" }, openingHours: [{ day: "monday", opensAt: "08:00", closesAt: "17:00" }], socialLinks: [{ label: "Instagram", url: "https://instagram.com/lunacafe" }] },
  presentation: { visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true }, theme: "forest-cream" },
});

test("registry lists and resolves the supported cafe template version", () => {
  assert.deepEqual(listTemplates().map(({ id, version }) => ({ id, version })), [{ id: "cafe", version: "1" }, { id: "cafe", version: "2" }, { id: "cafe", version: "3" }]);
  assert.equal(getTemplate("cafe", "1")?.name, "Restaurant & Café");
  assert.equal(getTemplate("cafe", "2")?.name, "Restaurant & Café");
  assert.equal(getTemplate("unknown", "1"), undefined);
});

test("template parsing accepts runtime branding entitlement data without adding it to saved content", () => {
  const initial = createInitialCafeWebsiteContent({ slug: "runtime-branding", businessName: "Runtime Branding", description: "Runtime entitlement parsing." });
  const { content } = parseTemplateContent({ ...initial, platformBrandingEnabled: false });
  assert.equal(content.slug, "runtime-branding");
  assert.equal("platformBrandingEnabled" in content, false);
});

test("presentation template registry exposes the three implemented visual directions", () => {
  assert.deepEqual(listCafePresentationTemplates().map(({ name }) => name), ["Signature", "Urban", "Heritage"]);
  assert.deepEqual(new Set(listCafePresentationTemplates().map(({ id }) => id)), new Set(["modern-editorial", "cafe-urban", "cafe-heritage"]));
});

test("template resolver rejects unknown IDs, unsupported versions, and invalid content", () => {
  assert.throws(() => parseTemplateContent({ ...content, templateId: "unknown" }), /not supported/u);
  assert.throws(() => parseTemplateContent({ ...content, templateVersion: "4" }), /not supported/u);
  assert.throws(() => parseTemplateContent({ ...content, hero: { title: "" } }));
});

test("v2 renderer retains FAQ/custom sections while public navigation stays tenant-scoped", () => {
  const initial = upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "builder-cafe", businessName: "Builder Cafe", description: "Coffee and food." }));
  initial.faq = { title: "Questions", questions: [{ id: "q-one", question: "Do you roast?", answer: "Yes." }] };
  initial.customSections = [{ id: "origin", title: "Coffee origins", navLabel: "Origins", body: "Sourced in Ethiopia." }];
  initial.presentation.sections.push(
    { id: "faq", type: "faq", title: "Questions", navLabel: "FAQ", visible: true },
    { id: "origin", type: "custom", title: "Coffee origins", navLabel: "Origins", visible: true },
  );
  initial.presentation.design = "ethiopian-heritage";
  initial.presentation.palette = "ocean-stone";
  initial.presentation.mode = "dark";
  initial.presentation.font = "elegant-serif";
  const { template, content: parsed } = parseTemplateContent(initial);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  for (const value of ["cafe-design--ethiopian-heritage", "cafe-palette--ocean-stone", 'data-mode="dark"', 'data-font="elegant-serif"', 'href="/site/builder-cafe"', 'href="/site/builder-cafe/menu"', "Do you roast?", "Sourced in Ethiopia."]) assert.ok(html.includes(value), `expected v2 render to include ${value}`);
  assert.doesNotMatch(html, /href="\/site\/builder-cafe#contacts"/u, "Contact is explicitly disabled in the legacy seed and must not appear in homepage navigation");
});

test("six template directions render their distinct design identifiers over shared content", () => {
  const initial = upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "design-cafe", businessName: "Design Cafe", description: "Coffee." }));
  for (const design of ["modern-editorial", "minimal-cafe", "premium-coffee", "artisan-roastery", "ethiopian-heritage", "contemporary-bistro"] as const) {
    const candidate = structuredClone(initial);
    candidate.presentation.design = design;
    const { template, content: parsed } = parseTemplateContent(candidate);
    const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
    assert.match(html, new RegExp(`cafe-design--${design}`, "u"));
    assert.match(html, /Design Cafe/u);
  }
});

test("Signature navigation includes every required section destination", () => {
  const { template, content: parsed } = parseTemplateContent(content);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  for (const destination of ['href="/site/luna-cafe"', 'href="/site/luna-cafe/menu"', 'href="/site/luna-cafe#about"', 'href="/site/luna-cafe#gallery"', 'href="/site/luna-cafe#contacts"']) {
    assert.ok(html.includes(destination), `expected navigation destination ${destination}`);
  }
  for (const label of ["Home", "Menu", "About", "Gallery", "Contact"]) assert.ok(html.includes(label));
});

test("v3 has a mandatory Products route and renders published catalog/detail pages", () => {
  const initial = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "shop-cafe", businessName: "Shop Café", description: "Coffee and goods." })));
  const { template, content: parsed } = parseTemplateContent(initial);
  const empty = renderToStaticMarkup(createElement(template.renderer, { content: parsed, routePath: "/site/shop-cafe/products" }));
  assert.match(empty, /Our collection is coming soon/u);
  assert.match(empty, /Products/u);
  const withProduct = structuredClone(initial);
  const stamp = new Date("2026-01-01T00:00:00.000Z").toISOString();
  withProduct.productCatalog.products.push({ id: "d505f968-7441-4e58-a864-2123daf6c916", slug: "coffee-beans", name: "Coffee beans", shortDescription: "Single origin.", description: "Freshly roasted beans.", price: "550.00", categoryId: null, images: [{ id: "a9bfc0d3-a26e-486e-9ffb-f23e193e0d0b", imageUrl: "https://example.test/beans.jpg", alt: "Bag of coffee beans" }], colors: [], variants: [], specifications: [], availability: "available", featured: true, publicationStatus: "published", createdAt: stamp, updatedAt: stamp });
  const listing = renderToStaticMarkup(createElement(template.renderer, { content: withProduct, routePath: "/site/shop-cafe/products?sort=featured" }));
  assert.match(listing, /Coffee beans/u);
  assert.match(listing, /ETB/u);
  const detail = renderToStaticMarkup(createElement(template.renderer, { content: withProduct, routePath: "/site/shop-cafe/products/coffee-beans" }));
  assert.match(detail, /Freshly roasted beans\./u);
  assert.match(detail, /beans\.jpg/u);
});

test("v3 renders a dedicated menu and resolves item details by category and item IDs", () => {
  const initial = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "menu-cafe", businessName: "Menu Cafe", description: "Coffee." })));
  initial.presentation.design = "ethiopian-heritage";
  initial.presentation.palette = "ocean-stone";
  initial.presentation.mode = "dark";
  initial.presentation.font = "elegant-serif";
  initial.menu = { title: "Cafe menu", intro: "Fresh daily.", categories: [
    { id: "coffee", name: "Coffee", items: [{ id: "same", name: "Espresso", description: "Rich and short.", price: { amount: 80, currency: "ETB" }, featured: true }] },
    { id: "food", name: "Food", items: [{ id: "same", name: "Toast", price: { amount: 100, currency: "ETB" }, featured: false }] },
  ] };
  const { template, content: parsed } = parseTemplateContent(initial);
  const listing = renderToStaticMarkup(createElement(template.renderer, { content: parsed, routePath: "/site/menu-cafe/menu" }));
  assert.match(listing, /Our Menu/u);
  for (const value of ["cafe-design--ethiopian-heritage", "cafe-palette--ocean-stone", 'data-mode="dark"', 'data-font="elegant-serif"']) assert.ok(listing.includes(value), `menu listing should apply ${value}`);
  assert.match(listing, /Espresso/u);
  assert.match(listing, /Toast/u);
  const detail = renderToStaticMarkup(createElement(template.renderer, { content: parsed, routePath: "/site/menu-cafe/menu/%5B%22food%22%2C%22same%22%5D", publicReviews: createElement("section", { id: "public-reviews" }, createElement("h2", null, "Customer Reviews"), "Approved guest reviews") }));
  assert.match(detail, /Toast/u);
  for (const value of ["cafe-design--ethiopian-heritage", "cafe-palette--ocean-stone", 'data-mode="dark"', 'data-font="elegant-serif"']) assert.ok(detail.includes(value), `item detail should apply ${value}`);
  assert.match(detail, /aria-label="Breadcrumb"/u);
  assert.match(detail, /You May Also Like/u);
  assert.match(detail, /Customer Reviews/u);
  assert.match(detail, /Approved guest reviews/u);
  assert.doesNotMatch(detail, /Coming Soon|Customer feedback and ratings will be available/u);
  assert.match(detail, /Espresso/u, "other-category items fill the related-items section");
  const missing = renderToStaticMarkup(createElement(template.renderer, { content: parsed, routePath: "/site/menu-cafe/menu/missing" }));
  assert.match(missing, /Menu Cafe/u, "unknown menu item routes fall back to the cafe homepage");
});

test("cafe renderer outputs structured sections, prices, metadata content and accessible image text", () => {
  const { template, content: parsed } = parseTemplateContent(content);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  for (const text of ["Luna Cafe", "Our story", "Espresso", "ETB", "Sunlit cafe tables", "Contact details"]) assert.ok(html.includes(text), `expected rendered markup to include ${text}`);
  assert.match(html, /aria-label="Main navigation"/u);
  assert.doesNotMatch(html, /cafe-category-tabs/u);
  assert.doesNotMatch(html, /<script\b/u);
});

test("cafe homepage adds featured menu items between Hero and About without placeholder or catalog blocks", () => {
  const { template, content: parsed } = parseTemplateContent(content);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.match(html, /Featured menu items/u);
  assert.match(html, /Guest favorite|Featured/u);
  assert.match(html, /href="\/site\/luna-cafe\/menu"/u);
  assert.doesNotMatch(html, /New category|Featured products|View all products/u);
  const hero = html.indexOf("Luna Cafe");
  const featured = html.indexOf("Featured menu items");
  const about = html.indexOf('id="about"');
  const gallery = html.indexOf('id="gallery"');
  const contact = html.indexOf('id="contacts"');
  assert.ok(hero >= 0 && featured > hero && about > featured && gallery > about && contact > gallery);
});

test("homepage omits the featured menu section when its published menu has no featured items", () => {
  const noFeatured = CafeWebsiteContentSchema.parse({ ...content, menu: { title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "tea", name: "Tea", price: { amount: 45, currency: "ETB" }, featured: false }] }] } });
  const { template, content: parsed } = parseTemplateContent(noFeatured);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.doesNotMatch(html, /Featured menu items|View full menu|cafe-featured-menu/u);
  assert.match(html, /href="\/site\/luna-cafe\/menu"/u, "the full menu remains available from homepage navigation");
});

test("initial cafe content renders its local hero image and missing images retain the fallback", () => {
  const initial = createInitialCafeWebsiteContent({ slug: "mekdes-cafe", businessName: "Mekdes Cafe", description: "Coffee and good company." });
  const { template, content: defaultContent } = parseTemplateContent(initial);
  const defaultHtml = renderToStaticMarkup(createElement(template.renderer, { content: defaultContent }));
  assert.match(defaultHtml, /src="\/assets\/ethiopian-coffee-ceremony\.webp"/u);
  assert.match(defaultHtml, /alt="Coffee being poured from a black clay jebena during a traditional Ethiopian coffee ceremony"/u);
  assert.match(defaultHtml, /object-position:center 55%/u);

  const withoutImage = CafeWebsiteContentSchema.parse({ ...content, hero: { title: "Luna Cafe", description: "Coffee and injera." } });
  const fallbackHtml = renderToStaticMarkup(createElement(template.renderer, { content: withoutImage }));
  assert.match(fallbackHtml, /class="cafe-hero-image cafe-photo-placeholder"/u);
  assert.match(fallbackHtml, /Decorative coffee motif/u);
});

test("optional sections and hidden sections can be omitted without breaking rendering", () => {
  const withoutOptional = CafeWebsiteContentSchema.parse({
    templateId: "cafe", templateVersion: "1", slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe.",
    seo: { title: "Luna Cafe", description: "A neighborhood cafe." }, hero: { title: "Luna Cafe", description: "A neighborhood cafe." },
    presentation: { visibleSections: { hero: true, menu: false, about: false, gallery: false, contact: false }, theme: "forest-cream" },
  });
  const { template, content: parsed } = parseTemplateContent(withoutOptional);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.match(html, /Luna Cafe/u);
  assert.doesNotMatch(html, /id="menu"|id="about"|id="gallery"/u);
  assert.match(html, /id="contacts"/u, "the fixed Contact navigation keeps a stable anchor even without contact content");
});

test("empty menu categories are omitted without empty headings, spacing, or navigation", () => {
  const empty = CafeWebsiteContentSchema.parse({
    templateId: "cafe", templateVersion: "1", slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe.",
    seo: { title: "Luna Cafe", description: "A neighborhood cafe." }, hero: { title: "Luna Cafe", description: "A neighborhood cafe." },
    menu: { categories: [] }, presentation: { visibleSections: { hero: true, menu: true, about: false, gallery: false, contact: false } },
  });
  const { template, content: parsed } = parseTemplateContent(empty);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.doesNotMatch(html, /id="menu"|href="#menu"|cafe-menu-category/u);
  assert.doesNotMatch(html, /Espresso|ETB|USD/u);
});

test("only populated menu categories render and empty content sections are omitted", () => {
  const incomplete = CafeWebsiteContentSchema.parse({
    ...content,
    menu: { title: "Menu", categories: [{ id: "empty", name: "Empty section", items: [] }, ...content.menu!.categories] },
    gallery: { title: "Gallery", images: [] },
    about: { title: "Our story", story: "" },
    contact: {},
    presentation: { visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true }, theme: "forest-cream" },
  });
  const { template, content: parsed } = parseTemplateContent(incomplete);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.match(html, /Espresso/u);
  assert.doesNotMatch(html, /Empty section|id="about"|id="gallery"|href="#about"|href="#gallery"/u);
  assert.match(html, /href="\/site\/luna-cafe#contacts"/u);
  assert.doesNotMatch(html, /Our story|id="gallery"|class="cafe-gallery/u);
});

test("explicitly hidden populated sections do not render or appear in navigation, and blank CTAs stay omitted", () => {
  const hidden = CafeWebsiteContentSchema.parse({
    ...content,
    hero: { ...content.hero, primaryActionLabel: " ", secondaryActionLabel: "" },
    presentation: { ...content.presentation, visibleSections: { hero: true, menu: false, about: false, gallery: false, contact: false } },
  });
  const { template, content: parsed } = parseTemplateContent(hidden);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.doesNotMatch(html, /href="#menu"|href="#about"|href="#gallery"|cafe-actions/u);
  assert.doesNotMatch(html, /href="\/site\/luna-cafe#contacts"/u);
  assert.doesNotMatch(html, /id="menu"|id="about"|id="gallery"/u);
  assert.match(html, /id="contacts"/u, "the fixed Contact navigation keeps a stable anchor even without contact content");
});

test("partial contact details render only provided values", () => {
  const partial = CafeWebsiteContentSchema.parse({
    ...content,
    contact: { email: "hello@example.test" },
    presentation: { ...content.presentation, visibleSections: { ...content.presentation.visibleSections, contact: true } },
  });
  const { template, content: parsed } = parseTemplateContent(partial);
  const html = renderToStaticMarkup(createElement(template.renderer, { content: parsed }));
  assert.match(html, /mailto:hello@example\.test/u);
  assert.doesNotMatch(html, /tel:|Get directions|Opening hours/u);
});
