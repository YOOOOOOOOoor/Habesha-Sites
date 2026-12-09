import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { CafeWebsiteTemplate } from "@/templates/cafe/CafeWebsiteTemplate";
import { meetsMinimumProductRating, RatingSummary, usePublicProductRating, PublicRatingSummariesProvider } from "./PublicRatingSummaries";

const productA = "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b";
const productB = "e563789b-c96e-4fad-b834-b277c18400e4";

test("minimum-rating menu filter includes matching rated items and excludes unrated or lower-rated items", () => {
  assert.equal(meetsMinimumProductRating({ averageRating: 4.5, total: 2 }, 4), true);
  assert.equal(meetsMinimumProductRating({ averageRating: 3.9, total: 4 }, 4), false);
  assert.equal(meetsMinimumProductRating(undefined, 1), false);
  assert.equal(meetsMinimumProductRating(undefined, null), true);
});

test("rating summaries remain attached to their own product and show a clear unrated state", () => {
  function ProductRatingProbe() {
    return createElement("div", null,
      createElement(RatingSummary, { summary: usePublicProductRating(productA) }),
      createElement(RatingSummary, { summary: usePublicProductRating(productB) }));
  }
  const html = renderToStaticMarkup(createElement(PublicRatingSummariesProvider, { slug: "luna-cafe", initialSummaries: {
    enabled: true,
    products: [{ productId: productA, averageRating: 4, total: 1 }],
    menuItems: [],
  } }, createElement(ProductRatingProbe)));
  assert.match(html, /4\.0.*1 review/u);
  assert.match(html, /No ratings yet/u);
});

test("menu rating filter and per-item rating render across all six café designs", () => {
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "A neighborhood cafe." })));
  content.menu!.categories = [{ id: "coffee", name: "Coffee", items: [{ id: "jebena", name: "Jebena Buna", price: { amount: 180, currency: "ETB" }, featured: true }] }];
  const summaries = { enabled: true, products: [], menuItems: [{ menuCategoryId: "coffee", menuItemId: "jebena", averageRating: 4.5, total: 2 }] };
  for (const design of ["modern-editorial", "premium-coffee", "minimal-cafe", "artisan-roastery", "contemporary-bistro", "ethiopian-heritage"] as const) {
    content.presentation.design = design;
    const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content, routePath: "/site/luna-cafe/menu", initialRatingSummaries: summaries }));
    assert.match(html, /aria-label="Filter menu by rating"/u);
    assert.doesNotMatch(html, /Coming soon/u);
    assert.match(html, /4\.5.*2 reviews/u);
    assert.match(html, new RegExp(`cafe-design--${design}`, "u"));
  }
});
