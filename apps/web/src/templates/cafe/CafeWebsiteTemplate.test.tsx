import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeWebsiteContent, createInitialWebsiteTemplateContent, createMenuItemRouteKey, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { CafeWebsiteTemplate } from "./CafeWebsiteTemplate";
import type { CafeWebsiteContentV3, GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { createGeneratedTemplatePreviewContent } from "../templatePreview";

const content = () => {
  const site = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "reference-cafe", businessName: "Reference Cafe", description: "A neighborhood cafe." })));
  site.menu!.categories = [{ id: "coffee", name: "Coffee", items: [{ id: "jebena", name: "Jebena Buna", price: { amount: 180, currency: "ETB" }, featured: true }] }];
  site.about = { title: "Our story", story: "A neighborhood cafe story." };
  site.gallery!.images = [{ id: "counter", imageUrl: "/assets/templates/butter-crumb/baker-workspace.webp", alt: "A cafe counter" }];
  site.contact = { phone: "+251 911 000 000" };
  site.presentation.sections = site.presentation.sections.map((section) => ({ ...section, visible: section.type === "home" || section.type === "menu" || section.type === "about" || section.type === "gallery" || section.type === "contact" }));
  return site;
};
const render = (site = content(), routePath = "/site/reference-cafe/") => renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath }));

test("reference homepage orders Hero, Featured, About, Gallery, Contact and keeps the full catalog on Menu", () => {
  const html = render();
  const hero = html.indexOf("<h1");
  const featured = html.indexOf("Featured Menu Items");
  const about = html.indexOf("Our story</h2>");
  const gallery = html.indexOf("Gallery</h2>");
  const contact = html.indexOf("Visit &amp; Hours</h2>");
  assert.ok(hero >= 0 && hero < featured && featured < about && about < gallery && gallery < contact);
  assert.match(html, /Jebena Buna/u);
  // The full catalog tools (search, category, price and rating filters) stay off the home page.
  assert.doesNotMatch(html, /Search dishes and drinks|aria-label="Filter menu by rating"|aria-label="Menu category"/u);
  // The Signature home shows its menu section, linked to the full menu, and follows that section's visibility.
  assert.match(html, /<section class="sg-menu" id="menu"/u);
  assert.match(html, /href="\/site\/reference-cafe\/menu"/u);
  const withoutMenuSection = content();
  withoutMenuSection.presentation.sections = withoutMenuSection.presentation.sections.map((section) => section.type === "menu" ? { ...section, visible: false } : section);
  assert.doesNotMatch(render(withoutMenuSection), /id="menu"|class="sg-menu-cat"/u);
  // The full catalog with search and filters is still on the Menu route, as the Signature editorial menu.
  const fullMenu = render(content(), "/site/reference-cafe/menu");
  assert.match(fullMenu, /data-signature-page="menu"/u);
  assert.match(fullMenu, /Our Menu/u);
  assert.match(fullMenu, /aria-label="Search dishes and drinks"/u);
  assert.match(fullMenu, /aria-label="Filter menu by rating"/u);
  assert.match(fullMenu, /Jebena Buna/u);
  // The other built-in designs keep the shared catalog page with its category select.
  const legacySite = content();
  legacySite.presentation.design = "premium-coffee";
  const legacyMenu = render(legacySite, "/site/reference-cafe/menu");
  assert.match(legacyMenu, /Our Menu/u);
  assert.match(legacyMenu, /Search dishes and drinks\.\.\./u);
  assert.match(legacyMenu, /aria-label="Menu category"/u);
  assert.match(legacyMenu, /aria-label="Filter menu by rating"/u);
  assert.match(legacyMenu, /Jebena Buna/u);
  assert.doesNotMatch(legacyMenu, /sg-site|sg-mn/u);
});

test("homepage omits saved customer testimonials for all six built-in designs",()=>{
 const site=content();site.customerReviews.items=[{id:"d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b",customerName:"Mekdes",rating:5,photoUrl:null,createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z"}];
 for(const design of ["modern-editorial","premium-coffee","minimal-cafe","artisan-roastery","contemporary-bistro","ethiopian-heritage"] as const){site.presentation.design=design;const html=render(site);assert.doesNotMatch(html,/customer-reviews|Customer reviews|Mekdes/u);assert.match(html,new RegExp(`cafe-design--${design}`,"u"));assert.ok(html.lastIndexOf("</footer>")>0);}
 assert.doesNotMatch(render(site,"/site/reference-cafe/menu"),/customer-reviews|Customer reviews|Mekdes/u,"the shared reference renderer also omits saved homepage testimonials");
});

test("reference gallery uses selected image data and descriptive alt text", () => {
  const html = render();
  assert.match(html, /src="\/assets\/templates\/butter-crumb\/baker-workspace\.webp"/u);
  assert.match(html, /alt="A cafe counter"/u);
});

test("cafe decorative symbols render as valid Unicode in the shared template", () => {
  const site = createInitialCafeWebsiteContent({ slug: "unicode-cafe", businessName: "Sample Cafe", description: "A neighborhood cafe." });
  site.hero.imageUrl = "";
  const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/" }));
  assert.match(html, /✳/u);
  assert.match(html, /☕/u);
  assert.doesNotMatch(html, /ÃƒÂ¢|ÃƒÆ’|Ã¯Â¿Â½/u);
});

test("hidden featured menu stays hidden while About and Contact remain visible", () => {
  const site = content();
  site.featuredMenu.enabled = false;
  const html = render(site);
  assert.doesNotMatch(html, /Featured Menu Items/u);
  assert.match(html, /Our story/u);
  assert.match(html, /\+251 911 000 000/u);
});

test("homepage visibility keeps section content and navigation synchronized and never hides Hero", () => {
  const site = content();
  const sectionCases = [
    { type: "about", label: 'data-nav="about"', content: "A neighborhood cafe story." },
    { type: "gallery", label: 'data-nav="gallery"', content: "A cafe counter" },
    { type: "contact", label: 'data-nav="contact"', content: "+251 911 000 000" },
  ] as const;
  const initiallyEnabled = render(site);
  for (const entry of sectionCases) {
    assert.match(initiallyEnabled, new RegExp(entry.label, "u"));
    assert.ok(initiallyEnabled.includes(entry.content), `${entry.type} content should render while enabled`);
    const section = site.presentation.sections.find((item) => item.type === entry.type)!;
    section.visible = false;
    const hidden = render(site);
    assert.doesNotMatch(hidden, new RegExp(entry.label, "u"));
    assert.ok(!hidden.includes(entry.content), `${entry.type} content should be hidden`);
    section.visible = true;
    const reenabled = render(site);
    assert.match(reenabled, new RegExp(entry.label, "u"));
    assert.ok(reenabled.includes(entry.content), `${entry.type} content should return when re-enabled`);
  }

  const menuVisibility = site.presentation.sections.find((item) => item.type === "menu")!;
  menuVisibility.visible = false;
  site.featuredMenu.enabled = true;
  assert.match(render(site), /data-nav="featured"/u, "featuredMenu.enabled controls Featured navigation independently");
  site.featuredMenu.enabled = false;
  assert.doesNotMatch(render(site), /data-nav="featured"|Featured Menu Items/u);

  const home = site.presentation.sections.find((item) => item.type === "home")!;
  home.visible = false;
  const heroDisabled = render(site);
  assert.match(heroDisabled, /<h1/u);
  assert.match(heroDisabled, /data-nav="home"/u);
});

const generatedConfig: GeneratedTemplateDesignConfig = {
  palette: { primary: "#123456", secondary: "#234567", background: "#fefdfc", surface: "#eeeeee", text: "#111111", mutedText: "#555555", accent: "#aa3344", border: "#cccccc" },
  typography: { preset: "refined-heritage", scale: "expressive", headingWeight: "bold" },
  globalStyle: { mode: "dark", tone: "heritage", density: "spacious", sectionSpacing: "spacious", contentWidth: "wide" },
  header: { alignment: "centered", surface: "contrasting", navigationStyle: "underline" },
  hero: { layout: "centered", imagePosition: "right", textAlignment: "center", overlay: "soft" },
  menu: { presentation: "cards", columns: 3, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
  about: { layout: "contained", imagePosition: "right", textAlignment: "center" },
  gallery: { presentation: "featured", columns: 4, imageShape: "portrait" },
  contact: { layout: "card", alignment: "center", mapAction: "button" },
  footer: { presentation: "centered", divider: "ornamental" },
  cards: { style: "elevated", radius: "soft" },
  responsive: { breakpoint: "wide", mobileNavigation: "stacked", mobileHeroOrder: "image-first", mobileMenuColumns: 1 },
};

test("generated design config styles existing v3 content without changing its content model", () => {
  const site = content();
  const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/reference-cafe/", generatedDesignConfig: generatedConfig }));
  assert.match(html, /data-generated="true"/u);
  assert.match(html, /data-menu-presentation="cards"/u);
  assert.match(html, /data-gallery-columns="4"/u);
  assert.match(html, /data-responsive-breakpoint="wide"/u);
  assert.match(html, /--cafe-gen-primary:#123456/u);
  assert.match(html, /--review-primary:#123456/u);
  assert.match(html, /--review-background:#fefdfc/u);
  assert.match(html, /Jebena Buna/u);
  assert.match(html, /Our story/u);
  assert.match(html, /A cafe counter/u);
  assert.match(html, /\+251 911 000 000/u);
});

test("generated rendering keeps hidden sections hidden and tolerates absent optional content", () => {
  const site = content();
  site.presentation.sections = site.presentation.sections.map((section) => section.type === "gallery" ? { ...section, visible: false } : section);
  site.about = undefined;
  site.contact = undefined;
  const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/reference-cafe/", generatedDesignConfig: generatedConfig }));
  assert.doesNotMatch(html, /id="gallery"/u);
  assert.doesNotMatch(html, /id="contacts"/u);
  assert.match(html, /Jebena Buna/u);
});

test("contact map uses the editable location and disappears when disabled", () => {
  const site = content();
  site.contact = { ...site.contact, address: { street: "Bole Road", locality: "Addis Ababa", country: "Ethiopia" }, mapEnabled: true, mapAddress: "Bole Road, Addis Ababa, Ethiopia", mapCoordinates: { latitude: 8.99683, longitude: 38.76233 } };
  for (const design of ["modern-editorial", "ethiopian-heritage"] as const) {
    site.presentation.design = design;
    const html = render(site);
    assert.match(html, new RegExp(`cafe-design--${design}`, "u"));
    assert.match(html, /public-location-map/u);
    assert.match(html, /aria-label="Expand map"/u);
  }
  site.contact.mapEnabled = false;
  const disabled = render(site);
  assert.doesNotMatch(disabled, /public-location-map/u);
  assert.match(disabled, /Bole Road/u);
});

test("contact map renders saved coordinates independently from the mailing address", () => {
  const site = content();
  site.contact = { ...site.contact, address: { street: "Mailing address", locality: "Addis Ababa" }, mapEnabled: true, mapCoordinates: { latitude: 9.012345, longitude: 38.765432 } };
  const html = render(site);
  assert.match(html, /public-location-map/u);
  assert.match(html, /Mailing address/u);
});

test("different generated configs change presentation while reusing identical customer content", () => {
  const site = content();
  const alternative = { ...generatedConfig, palette: { ...generatedConfig.palette, primary: "#abcdef" }, menu: { presentation: "editorial" as const, columns: 1 as const, priceAlignment: "inline" as const, imagePlacement: "top" as const, categoryNavigation: "tabs" as const } };
  const a = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/reference-cafe/menu", generatedDesignConfig: generatedConfig }));
  const b = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/reference-cafe/menu", generatedDesignConfig: alternative }));
  assert.match(a, /--cafe-gen-primary:#123456/u);
  assert.match(b, /--cafe-gen-primary:#abcdef/u);
  assert.match(a, /data-menu-presentation="cards"/u);
  assert.match(b, /data-menu-presentation="editorial"/u);
  assert.match(a, /Jebena Buna/u);
  assert.match(b, /Jebena Buna/u);
});

test("the four generated menu presentations use different structures and reuse the same menu data", () => {
  const site = content();
  const layouts = ["editorial", "image-card", "minimal-list", "categorized"] as const;
  const outputs = layouts.map((presentation) => ({ presentation, html: renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/reference-cafe/menu", generatedDesignConfig: { ...generatedConfig, menu: { ...generatedConfig.menu, presentation } } })) }));
  for (const { presentation, html } of outputs) {
    assert.match(html, new RegExp(`data-menu-layout="${presentation}"`, "u"));
    assert.match(html, /Jebena Buna/u);
    assert.match(html, /ETB/u);
  }
  assert.match(outputs[0]!.html, /cafe-generated-menu-groups--editorial/u);
  assert.match(outputs[1]!.html, /cafe-generated-image-card/u);
  assert.match(outputs[1]!.html, /class="cafe-generated-image-card__placeholder"/u, "missing food images render a graceful placeholder");
  assert.match(outputs[2]!.html, /cafe-generated-menu-groups--minimal-list/u);
  assert.match(outputs[3]!.html, /cafe-generated-category-grid/u);
  assert.match(outputs[3]!.html, /aria-label="Menu categories"/u);
  assert.notEqual(outputs[0]!.html, outputs[1]!.html);
  assert.notEqual(outputs[2]!.html, outputs[3]!.html);
});

test("generated designs keep the shared menu and item pages even on Signature content", () => {
  const site = content();
  assert.equal(site.presentation.design, "modern-editorial");
  for (const routePath of ["/site/reference-cafe/menu", `/site/reference-cafe/menu/${createMenuItemRouteKey("coffee", "jebena")}`]) {
    const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath, generatedDesignConfig: generatedConfig }));
    assert.doesNotMatch(html, /sg-site|sg-mn|sg-item-/u, routePath);
    assert.match(html, /Jebena Buna/u);
  }
});

test("generated image-card menu stays single-column in a mobile preview", () => {
  const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: content(), routePath: "/site/reference-cafe/menu", viewportWidth: 390, generatedDesignConfig: { ...generatedConfig, menu: { ...generatedConfig.menu, presentation: "image-card", imagePlacement: "left" } } }));
  assert.match(html, /cafe-generated-image-grid is-compact/u);
  assert.match(html, /data-menu-image-placement="left"/u);
  assert.match(html, /Jebena Buna/u);
});

test("generated preview uses ordinary local sample content and needs no website assignment", () => {
  const sample = createGeneratedTemplatePreviewContent(generatedConfig);
  assert.equal(sample.templateVersion, "3");
  assert.equal(sample.slug, "template-modern-editorial");
  const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: sample, routePath: `/site/${sample.slug}/`, generatedDesignConfig: generatedConfig }));
  assert.match(html, /data-generated="true"/u);
  assert.match(html, /Traditional Jebena Buna/u);
});

test("draft brand colors are rendered into the public template and reference preview", () => {
  const site = content();
  site.presentation.palette = "terracotta-linen";
  site.presentation.brandColors = { primary: "#A65338", secondary: "#6F6340", background: "#F5EBDD", text: "#342B26" };
  const html = render(site);
  assert.match(html, /--cafe-brand-primary:#A65338/u);
  assert.match(html, /--cafe-brand-secondary:#6F6340/u);
  assert.match(html, /--cafe-brand-background:#F5EBDD/u);
  assert.match(html, /--cafe-brand-text:#342B26/u);
  assert.match(html, /cafe-design--modern-editorial/u);
});

test("new default cafe renders its homepage, full menu, and category-aware item route", () => {
  const created = createInitialWebsiteTemplateContent("cafe", "3", { slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe." }).content as Parameters<typeof CafeWebsiteTemplate>[0]["content"];
  // The default design is Signature, whose menu pages are covered in SignatureCafeMenu.test.tsx.
  // The shared catalog and item pages are exercised here through another built-in design.
  const legacy = structuredClone(created) as CafeWebsiteContentV3;
  legacy.presentation.design = "premium-coffee";
  const home = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: created, routePath: "/site/luna-cafe" }));
  assert.match(home, /Single-origin Ethiopian coffee, roasted daily/u);
  assert.match(home, /House Favorites/u);
  assert.match(home, /From Highland Harvest to Your Morning Cup/u);
  assert.match(home, /Inside Luna Cafe/u);
  assert.match(home, /Visit &amp; Hours/u);
  assert.match(home, /Instagram: @examplecafe/u);
  assert.doesNotMatch(home, /href="https:\/\/instagram\.com/u);
  assert.match(home, new RegExp(`\\u00a9 ${new Date().getFullYear()} Luna Cafe`, "u"));
  assert.match(home, /Powered by Habesha Sites/u);
  assert.doesNotMatch(home, /Footer navigation|Back to top/u);

  const menu = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: legacy, routePath: "/site/luna-cafe/menu" }));
  assert.match(menu, /Search dishes and drinks\.\.\./u);
  assert.match(menu, /aria-label="Menu category"/u);
  assert.match(menu, /<option[^>]*>All Categories<\/option>/u);
  assert.match(menu, /<option[^>]*value="signature-coffee-ceremony"[^>]*>Coffee &amp; Tea<\/option>/u);
  assert.match(menu, /<option[^>]*value="morning-plates-bakery"[^>]*>Breakfast &amp; Bakery<\/option>/u);
  assert.match(menu, /<option[^>]*value="spiced-teas-refreshers"[^>]*>Light Bites<\/option>/u);
  assert.match(menu, /aria-label="Filter menu by rating"/u);
  assert.match(menu, /All ratings/u);
  assert.match(menu, /No rating/u);
  assert.match(menu, /4 stars &amp; up/u);
  assert.doesNotMatch(menu, /Coming soon/u);
  assert.match(menu, /Minimum price/u);
  assert.match(menu, /Maximum price/u);
  assert.match(menu, /matching items/u);
  assert.doesNotMatch(menu, /Browse categories|aria-label="Menu categories"/u);
  assert.doesNotMatch(menu, /<section[^>]*><h2[^>]*>Coffee &amp; Tea/u);
  assert.match(menu, /Coffee &amp; Tea/u);
  assert.match(menu, /Breakfast &amp; Bakery/u);
  assert.match(menu, /Light Bites/u);
  assert.match(menu, /Shai Beshenna \(Spiced Black Tea\)/u);
  assert.match(menu, /Toasted Sesame &amp; Honey Twist/u);

  const emptyCategories = structuredClone(legacy);
  emptyCategories.menu!.categories = [];
  const menuWithoutCategories = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: emptyCategories, routePath: "/site/luna-cafe/menu" }));
  assert.match(menuWithoutCategories, /aria-label="Menu category"/u);
  assert.match(menuWithoutCategories, /All Categories/u);
  assert.doesNotMatch(menuWithoutCategories, /Browse categories|aria-label="Menu categories"/u);

  const itemKey = createMenuItemRouteKey("signature-coffee-ceremony", "traditional-jebena-buna");
  const item = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: legacy, routePath: `/site/luna-cafe/menu/${itemKey}`, publicReviews: createElement("section", { id: "public-reviews" }, createElement("h2", null, "Customer Reviews"), "Approved guest reviews") }));
  assert.match(item, /Traditional Jebena Buna/u);
  assert.match(item, /Slow-brewed in a seasoned black clay jebena/u);
  assert.match(item, /aria-label="Breadcrumb"/u);
  assert.match(item, /About This Drink/u);
  assert.match(item, /Customer Reviews/u);
  assert.match(item, /You May Also Like/u);
  assert.match(item, /Approved guest reviews/u);
  assert.doesNotMatch(item, /Customer feedback and ratings will be available in a future update\.|Coming Soon/u);
  assert.ok(item.indexOf("About This Drink") < item.indexOf("Visit the"));
  assert.ok(item.indexOf("Visit the") < item.indexOf("public-reviews"));
  assert.ok(item.indexOf("public-reviews") < item.indexOf("You May Also Like"));
  assert.match(item, /href="tel:\+12025550100"/u);
  assert.match(item, /House Favorite/u);
  assert.match(item, new RegExp(`\\u00a9 ${new Date().getFullYear()} Luna Cafe`, "u"));
  assert.match(item, /Powered by Habesha Sites/u);
  assert.doesNotMatch(item, /Footer navigation|Back to top/u);

  const previewReviews = createElement("section", { id: "preview-reviews" }, createElement("h2", null, "Reviews for Luna Cafe"), "No reviews yet for Luna Cafe.");
  const previewHome = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: created, routePath: "/site/luna-cafe", previewReviews }));
  assert.doesNotMatch(previewHome, /preview-reviews|Reviews for Luna Cafe|Add a Review|No reviews yet for Luna Cafe/u);
  const previewMenu = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: created, routePath: "/site/luna-cafe/menu", previewReviews }));
  assert.doesNotMatch(previewMenu, /preview-reviews|Reviews for Luna Cafe|Add a Review|No reviews yet for Luna Cafe/u);
  const previewItem = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: legacy, routePath: `/site/luna-cafe/menu/${itemKey}`, previewReviews }));
  assert.equal((previewItem.match(/id="preview-reviews"/gu) ?? []).length, 1);
  assert.ok(previewItem.indexOf("Visit the") < previewItem.indexOf("preview-reviews"));
  assert.ok(previewItem.indexOf("preview-reviews") < previewItem.indexOf("You May Also Like"));

  const productSite = structuredClone(created) as CafeWebsiteContentV3;
  productSite.productCatalog.products = [
    { id: "preview-product", slug: "preview-product", name: "Preview Product", shortDescription: "A preview item.", description: "A preview item description.", price: "120.00", categoryId: "preview-category", images: [], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "published", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    { id: "related-product", slug: "related-product", name: "Related Product", shortDescription: "Another preview item.", description: "Another preview item description.", price: "130.00", categoryId: "preview-category", images: [], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "published", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  ];
  productSite.productCatalog.categories = [{ id: "preview-category", slug: "preview-category", name: "Preview category", order: 0 }];
  const productPreview = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: productSite, routePath: "/site/luna-cafe/products/preview-product", previewReviews }));
  assert.equal((productPreview.match(/id="preview-reviews"/gu) ?? []).length, 1);
  assert.ok(productPreview.indexOf("preview-reviews") < productPreview.indexOf("You may also like"));

  const teaKey = createMenuItemRouteKey("signature-coffee-ceremony", "shai-beshenna");
  const tea = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: legacy, routePath: `/site/luna-cafe/menu/${teaKey}` }));
  assert.match(tea, /Coffee &amp; Tea/u);
  assert.match(tea, /About This Drink/u);
  assert.doesNotMatch(tea, /House Favorite/u);
});

test("public platform branding follows its effective entitlement on customer pages", () => {
  const site = createInitialWebsiteTemplateContent("cafe", "3", { slug: "brand-check", businessName: "Brand Check", description: "Test branding." }).content as Parameters<typeof CafeWebsiteTemplate>[0]["content"];
  const branded = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/brand-check", platformBrandingEnabled: true }));
  const unbranded = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/brand-check", platformBrandingEnabled: false }));
  assert.match(branded, /Powered by Habesha Sites/u);
  assert.doesNotMatch(unbranded, /Powered by Habesha Sites/u);
});

test("preview tolerates an incomplete social link while it is being configured", () => {
  const site = content();
  site.contact!.socialLinks = [{ label: "Instagram", url: "" }];
  const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: site, routePath: "/site/reference-cafe/" }));
  assert.match(html, /Reference Cafe/u);
  assert.doesNotMatch(html, /Preview could not be loaded|This page could not be previewed/u);
});
