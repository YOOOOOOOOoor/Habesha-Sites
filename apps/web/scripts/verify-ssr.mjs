import assert from "node:assert/strict";
import { render } from "../dist/server/entry-server.js";
import { createInitialWebsiteTemplateContent, createMenuItemRouteKey } from "@habesha/contracts";

const testWebsite = {
  templateId: "cafe",
  templateVersion: "1",
  slug: "test-business",
  businessName: "Test Business Cafe",
  description: "Temporary SSR smoke-test content.",
  seo: {
    title: "Test Business Cafe | Habesha Sites",
    description: "A temporary description for the SSR smoke test.",
    canonicalUrl: "https://example.test/site/test-business",
    openGraphImageUrl: "https://example.test/test-business.jpg",
  },
  hero: { title: "Test Business Cafe", description: "Temporary SSR smoke-test content." },
  menu: { title: "Our menu", categories: [] },
  presentation: { visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true }, theme: "forest-cream" },
};

const html = render("/site/test-business", testWebsite);

assert.match(html, /Test Business Cafe/);
assert.match(html, /Temporary SSR smoke-test content\./);
assert.match(html, /<title>Test Business Cafe \| Habesha Sites<\/title>/);
assert.match(html, /name="description" content="A temporary description for the SSR smoke test\."/);
assert.match(html, /rel="canonical" href="https:\/\/example\.test\/site\/test-business"/);
assert.match(html, /property="og:image" content="https:\/\/example\.test\/test-business\.jpg"/);

const v2Website = {
  ...testWebsite,
  templateVersion: "2",
  faq: { title: "Questions", questions: [{ id: "q-1", question: "Do you roast?", answer: "Yes, locally." }] },
  customSections: [{ id: "sourcing", title: "Our coffee", navLabel: "Sourcing", body: "Sourced in Ethiopia." }],
  presentation: {
    visibleSections: { hero: true, menu: false, about: false, gallery: false, contact: false },
    theme: "forest-cream",
    sections: [
      { id: "home", type: "home", title: "Home", navLabel: "Home", visible: true },
      { id: "faq", type: "faq", title: "Questions", navLabel: "FAQ", visible: true },
      { id: "sourcing", type: "custom", title: "Our coffee", navLabel: "Sourcing", visible: true },
    ],
    design: "modern-editorial",
    palette: "forest-cream",
    mode: "light",
    font: "modern-sans",
  },
};
const v2Html = render("/site/test-business", v2Website);
assert.match(v2Html, /Do you roast\?/);
assert.match(v2Html, /Sourced in Ethiopia\./);
assert.match(v2Html, /id="faq"/);
assert.match(v2Html, /id="sourcing"/);
for (const design of ["modern-editorial", "minimal-cafe", "premium-coffee", "ethiopian-heritage", "contemporary-bistro"]) {
  const designHtml = render("/site/test-business", { ...v2Website, presentation: { ...v2Website.presentation, design } });
  assert.match(designHtml, new RegExp(`cafe-design--${design}`));
}

const defaultCafe = createInitialWebsiteTemplateContent("cafe", "3", {
  slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe.",
}).content;
const defaultHome = render("/site/luna-cafe", defaultCafe);
assert.match(defaultHome, /House Favorites/u);
assert.match(defaultHome, /Visit &amp; Hours/u);
const defaultMenu = render("/site/luna-cafe/menu", defaultCafe);
assert.match(defaultMenu, /Coffee &amp; Tea/u);
assert.match(defaultMenu, /Breakfast &amp; Bakery/u);
assert.match(defaultMenu, /Light Bites/u);
const itemKey = createMenuItemRouteKey("signature-coffee-ceremony", "traditional-jebena-buna");
const defaultItem = render(`/site/luna-cafe/menu/${itemKey}`, defaultCafe);
assert.match(defaultItem, /Traditional Jebena Buna/u);
assert.match(defaultItem, /Slow-brewed in a seasoned black clay jebena/u);

console.log("SSR smoke tests passed for legacy content, design variants, and default cafe home/menu/item routes.");
