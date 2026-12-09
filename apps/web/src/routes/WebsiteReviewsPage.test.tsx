import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { filterWebsiteReviews, moderationReviewScope, type ModerationReview } from "./WebsiteReviewsPage";

const reviews: ModerationReview[] = [
  { id: "p5", targetType: "product", targetId: "product-a", targetName: "Traditional Jebena Buna", productId: "product-a", productName: "Traditional Jebena Buna", productSlug: "traditional-jebena-buna", rating: 5, displayName: "A", body: "Visible five star review", status: "approved", createdAt: "2026-11-01T00:00:00.000Z" },
  { id: "p4", targetType: "website", targetId: null, targetName: null, productId: null, productName: null, productSlug: null, rating: 4, displayName: "B", body: "Hidden four star review", status: "hidden", createdAt: "2026-11-02T00:00:00.000Z" },
  { id: "a5", targetType: "product", targetId: "product-b", targetName: "Gedeb Pour-Over", productId: "product-b", productName: "Gedeb Pour-Over", productSlug: "gedeb-pour-over", rating: 5, displayName: "C", body: "Approved five star review", status: "approved", createdAt: "2026-11-03T00:00:00.000Z" },
];

test("rating filter works across all statuses", () => {
  assert.deepEqual(filterWebsiteReviews(reviews, "", 5).map(({ id }) => id), ["p5", "a5"]);
});

test("status and rating filters combine without changing either criterion", () => {
  assert.deepEqual(filterWebsiteReviews(reviews, "hidden", 4).map(({ id }) => id), ["p4"]);
});

test("filters show a clear empty result when no review matches", () => {
  assert.deepEqual(filterWebsiteReviews(reviews, "hidden", 2), []);
});

test("resetting rating and status to All restores the complete loaded list", () => {
  assert.deepEqual(filterWebsiteReviews(reviews, "", null), reviews);
  assert.deepEqual(filterWebsiteReviews(reviews, "hidden", null).map(({ id }) => id), ["p4"]);
});

test("moderation labels product-specific and general website reviews distinctly", () => {
  assert.equal(moderationReviewScope(reviews[0]!), "Product: Traditional Jebena Buna");
  assert.equal(moderationReviewScope(reviews[1]!), "General website review");
  assert.equal(moderationReviewScope({ ...reviews[0]!, targetType: "menu_item", targetName: "Traditional Jebena Buna" }), "Menu item: Traditional Jebena Buna");
});

test("customer review management exposes visibility controls without approval or rejection actions", async () => {
  const source=await readFile(new URL("./WebsiteReviewsPage.tsx",import.meta.url),"utf8");
  assert.match(source,/Make visible/u);
  assert.match(source,/Hide review</u);
  assert.doesNotMatch(source,/>Approve</u);
  assert.doesNotMatch(source,/>Reject</u);
  assert.doesNotMatch(source,/Approve reviews before they appear/u);
});
