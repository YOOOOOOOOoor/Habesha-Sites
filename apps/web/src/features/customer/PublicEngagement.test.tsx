import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicEngagement, PublicReviewForm, PublicReviewsDisplay, PublicReviewsPreview, publicReviewSubmission } from "./PublicEngagement";

test("product review section has an obvious Add a Review action and opens with a useful loading state", () => {
  const html = renderToStaticMarkup(createElement(PublicEngagement, { slug: "luna-cafe", path: "/products/coffee", productId: "e563789b-c96e-4fad-b834-b277c18400e4", productName: "Coffee" }));
  assert.match(html, /Coffee reviews/u);
  assert.match(html, /Add a Review/u);
  assert.match(html, /Loading reviews/u);
  assert.doesNotMatch(html, /Coming Soon|type="file"/u);
});

test("public review display shows visitor review details, rating totals, and submission dates", () => {
  const html = renderToStaticMarkup(createElement(PublicReviewsDisplay, { data: {
    enabled: true, averageRating: 4.5, total: 2,
    reviews: [{ id: "approved-review", rating: 5, displayName: "Mekdes", body: "A lovely coffee and warm service.", createdAt: "2026-11-12T00:00:00.000Z" }],
  } }));
  assert.match(html, /4\.5/);
  assert.match(html, /2 reviews/u);
  assert.match(html, /Mekdes/u);
  assert.match(html, /A lovely coffee and warm service\./u);
  assert.match(html, /5 out of 5 stars/u);
  assert.match(html, /<time dateTime="2026-11-12T00:00:00\.000Z">/u);
  assert.doesNotMatch(html, /No reviews yet|Customer Reviews/u);
});

test("empty review state is compact, uses natural copy, and does not expose a subject name", () => {
  const display = renderToStaticMarkup(createElement(PublicReviewsDisplay, { data: { enabled: true, averageRating: 0, total: 0, reviews: [] } }));
  const section = renderToStaticMarkup(createElement(PublicEngagement, { slug: "luna-cafe", path: "/products/coffee", productId: "e563789b-c96e-4fad-b834-b277c18400e4", productName: "Coffee" }));
  assert.match(display, /No reviews yet\. Be the first to leave a review!/u);
  assert.doesNotMatch(display, /✦|share your experience|Coffee|luna-cafe/u);
  assert.match(section, /Add a Review/u);
});

test("visitor review form uses the supported name, rating, and bounded review text fields", () => {
  const html = renderToStaticMarkup(createElement(PublicReviewForm, { onSubmit: () => undefined }));
  assert.match(html, /maxLength="80"[^>]*name="displayName"/u);
  assert.match(html, /name="rating"[^>]*required/u);
  assert.match(html, /name="body"[^>]*required[^>]*minLength="10"[^>]*maxLength="3000"/u);
  assert.match(html, /Submit review/u);
  assert.match(html, /appear here as soon as it is submitted/u);
  assert.doesNotMatch(html, /type="file"|photoAssetId/u);
});

test("review submission always carries its product or menu-item detail target", () => {
  const productId = "e563789b-c96e-4fad-b834-b277c18400e4";
  const input = { rating: 4, displayName: "  Mekdes  ", body: "  Wonderful coffee and service.  " };
  assert.deepEqual(publicReviewSubmission(input, { productId }), { rating: 4, displayName: "Mekdes", body: "Wonderful coffee and service.", productId });
  assert.deepEqual(publicReviewSubmission(input, { menuCategoryId: "signature-coffee-ceremony", menuItemId: "traditional-jebena-buna" }), { rating: 4, displayName: "Mekdes", body: "Wonderful coffee and service.", menuCategoryId: "signature-coffee-ceremony", menuItemId: "traditional-jebena-buna" });
});

test("public review panel is not rendered without a product or menu-item context", () => {
  const html = renderToStaticMarkup(createElement(PublicEngagement, { slug: "luna-cafe", path: "/" }));
  assert.equal(html, "");
});

test("review preview shows the natural item review empty state without a website name", () => {
  const html = renderToStaticMarkup(createElement(PublicReviewsPreview, { businessName: "mkl" }));
  assert.match(html, /Customer Reviews/u);
  assert.match(html, /Add a Review/u);
  assert.match(html, /No reviews yet\. Be the first to leave a review!/u);
  assert.doesNotMatch(html, /mkl|✦|Reviews for|share your experience/u);
});
