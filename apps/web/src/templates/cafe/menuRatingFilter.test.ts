import assert from "node:assert/strict";
import test from "node:test";
import { filterCafeMenuItems, menuItemMatchesRating } from "./menuRatingFilter";

const items = [
  { id: "rated", name: "Jebena Buna", description: "Coffee", categoryId: "coffee", price: 180 },
  { id: "unrated", name: "Pour Over", description: "Coffee", categoryId: "coffee", price: 220 },
  { id: "tea", name: "Spiced Tea", description: "Tea", categoryId: "tea", price: 80 },
];
const ratings = new Map([ ["rated", { averageRating: 4.5, total: 2 }] ]);
const getRating = (item: typeof items[number]) => ratings.get(item.id);

test("No rating matches items without approved and visible public reviews", () => {
  assert.deepEqual(filterCafeMenuItems(items, { rating: "no-rating" }, getRating).map((item) => item.id), ["unrated", "tea"]);
  assert.equal(menuItemMatchesRating({ averageRating: 0, total: 0 }, "no-rating"), true);
  assert.equal(menuItemMatchesRating({ averageRating: 4, total: 1 }, "no-rating"), false);
});

test("No rating combines with search, category, and price filters", () => {
  const result = filterCafeMenuItems(items, { rating: "no-rating", search: "coffee", categoryId: "coffee", minimumPrice: "200", maximumPrice: "230" }, getRating);
  assert.deepEqual(result.map((item) => item.id), ["unrated"]);
});

test("existing minimum-rating filtering still combines with search, category, and price", () => {
  const result = filterCafeMenuItems(items, { rating: "4", search: "jebena", categoryId: "coffee", minimumPrice: "100", maximumPrice: "200" }, getRating);
  assert.deepEqual(result.map((item) => item.id), ["rated"]);
});

test("All ratings keeps rated and unrated items and other filters keep their behavior", () => {
  assert.deepEqual(filterCafeMenuItems(items, { rating: "" }, getRating).map((item) => item.id), ["rated", "unrated", "tea"]);
  assert.deepEqual(filterCafeMenuItems(items, { categoryId: "coffee", minimumPrice: "200" }, getRating).map((item) => item.id), ["unrated"]);
});
