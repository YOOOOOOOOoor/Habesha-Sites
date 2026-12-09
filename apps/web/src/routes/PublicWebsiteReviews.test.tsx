import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { CafeWebsiteContentV3Schema, createInitialWebsiteTemplateContent, GeneratedTemplateDesignConfigSchema } from "@habesha/contracts";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { PublicWebsitePage } from "./PublicWebsitePage";

function publishedSite() {
  const initial = createInitialWebsiteTemplateContent("cafe", "3", { slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and food." });
  const site = CafeWebsiteContentV3Schema.parse(initial.content);
  site.productCatalog.products = [{
    id: "e563789b-c96e-4fad-b834-b277c18400e4", slug: "traditional-jebena-buna", name: "Traditional Jebena Buna", shortDescription: "", description: "Slow brewed coffee.",
    price: "100", categoryId: null, images: [{ id: "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", imageUrl: "/assets/buna.jpg", alt: "Jebena coffee" }], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "published", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
  }];
  site.menu = { title: "Our Menu", categories: [{ id: "coffee", name: "Coffee", type: "drinks", items: [{ id: "buna", name: "Traditional Jebena Buna", description: "Slow brewed coffee.", price: { amount: 100, currency: "ETB" }, featured: false }] }] };
  return site;
}

const generatedDesignConfig = GeneratedTemplateDesignConfigSchema.parse({
  palette: { primary: "#1e3a2f", secondary: "#9a6b3b", background: "#faf9f6", surface: "#ffffff", text: "#1c1b18", mutedText: "#66665c", accent: "#b8834a", border: "#ded8ce" },
  typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" },
  globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
  header: { alignment: "left", surface: "solid", navigationStyle: "links" },
  hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "none" },
  menu: { presentation: "editorial", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
  about: { layout: "split", imagePosition: "left", textAlignment: "left" },
  gallery: { presentation: "grid", columns: 3, imageShape: "landscape" },
  contact: { layout: "card", alignment: "left", mapAction: "button" },
  footer: { presentation: "centered", divider: "solid" },
  cards: { style: "soft", radius: "rounded" },
  responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "image-first", mobileMenuColumns: 1 },
});

function renderAt(path: string, options: { generated?: boolean; withTestimonials?: boolean; design?: CafeWebsiteContentV3["presentation"]["design"]; palette?: CafeWebsiteContentV3["presentation"]["palette"]; mode?: CafeWebsiteContentV3["presentation"]["mode"] } = {}) {
  const site = publishedSite();
  if (options.design) site.presentation.design = options.design;
  if (options.palette) site.presentation.palette = options.palette;
  if (options.mode) site.presentation.mode = options.mode;
  if (options.withTestimonials) site.customerReviews.items = [{ id: "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", customerName: "Mekdes", rating: 5, photoUrl: null, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }];
  const websiteData = options.generated ? { ...site, generatedDesignConfig } : site;
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] },
    createElement(Routes, null, createElement(Route, { path: "*", element: createElement(PublicWebsitePage, { websiteData }) }))));
}

test("public homepage has no homepage review section and keeps the footer last for built-in and generated designs", () => {
  for (const generated of [false, true]) {
    const html = renderAt("/site/luna-cafe", { generated, withTestimonials: true });
    assert.doesNotMatch(html, /From our guests|Customer reviews|Add a Review|No reviews yet|Mekdes/u);
    const footerEnd = html.lastIndexOf("</footer>");
    assert.ok(footerEnd >= 0, "homepage footer is present");
    assert.doesNotMatch(html.slice(footerEnd + "</footer>".length), /<section\b/u, "no homepage section follows the footer");
  }
});

test("built-in and generated product routes mount review forms for the product being viewed", () => {
  for (const generated of [false, true]) {
    const html = renderAt("/site/luna-cafe/products/traditional-jebena-buna", { generated });
    assert.match(html, /Traditional Jebena Buna reviews/u);
    assert.match(html, /Reviews for Traditional Jebena Buna/u);
    assert.match(html, /Add a Review/u);
    assert.doesNotMatch(html, /Coming Soon/u);
  }
});

test("product reviews inherit distinct light, dark, and generated website design settings", () => {
  for (const [design, palette, mode] of [["modern-editorial", "forest-cream", "light"], ["ethiopian-heritage", "ocean-stone", "dark"]] as const) {
    const html = renderAt("/site/luna-cafe/products/traditional-jebena-buna", { design, palette, mode });
    assert.match(html, new RegExp(`cafe-design--${design}`, "u"));
    assert.match(html, new RegExp(`cafe-palette--${palette}`, "u"));
    assert.match(html, new RegExp(`data-mode="${mode}"`, "u"));
    assert.match(html, /class="public-review-panel"/u);
  }
  const custom = { ...generatedDesignConfig, palette: { ...generatedDesignConfig.palette, primary: "#7a2645", accent: "#d4a94f", background: "#181719", surface: "#282629", text: "#f4edf0", mutedText: "#c4b9bf", border: "#51474d" }, globalStyle: { ...generatedDesignConfig.globalStyle, mode: "dark" as const } };
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/site/luna-cafe/products/traditional-jebena-buna"] }, createElement(Routes, null, createElement(Route, { path: "*", element: createElement(PublicWebsitePage, { websiteData: { ...publishedSite(), generatedDesignConfig: custom } }) }))));
  assert.match(html, /--cafe-gen-primary:#7a2645/u);
  assert.match(html, /--cafe-gen-accent:#d4a94f/u);
  assert.match(html, /--cafe-gen-font-family:/u);
});

test("built-in and generated menu-item detail routes receive their own review form", () => {
  for (const generated of [false, true]) {
    const html = renderAt("/site/luna-cafe/menu/coffee/buna", { generated });
    assert.match(html, /Traditional Jebena Buna reviews/u);
    assert.match(html, /Reviews for Traditional Jebena Buna/u);
    assert.match(html, /Add a Review/u);
  }
});
