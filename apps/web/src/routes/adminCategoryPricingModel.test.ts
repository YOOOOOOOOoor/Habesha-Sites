import assert from "node:assert/strict";
import { test } from "node:test";
import type { AdminCategoryPricing, PlanPricingAdmin } from "@habesha/contracts";
import {
  categoryPriceChanges, categoryPriceDraftFrom, customerBreakdown, defaultPriceFor, effectiveCategoryPrice, parseCategoryAmount, priceOrderWarnings, yearlySavingPercent,
} from "./adminCategoryPricingModel.js";

const at = "2026-12-01T00:00:00.000Z";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const defaults: PlanPricingAdmin = {
  plans: [
    { planKey: "basic", displayName: "Professional", isActive: true, isPublic: true, assignmentCount: 0 },
    { planKey: "premium", displayName: "Business Plus", isActive: true, isPublic: true, assignmentCount: 0 },
  ],
  prices: [
    { id: id(1), planKey: "basic", currency: "ETB", billingPeriod: "monthly", amount: 750, isActive: true, createdAt: at, updatedAt: at },
    { id: id(2), planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 7500, isActive: true, createdAt: at, updatedAt: at },
    { id: id(3), planKey: "premium", currency: "ETB", billingPeriod: "monthly", amount: 1500, isActive: true, createdAt: at, updatedAt: at },
    { id: id(4), planKey: "premium", currency: "ETB", billingPeriod: "annual", amount: 15000, isActive: false, createdAt: at, updatedAt: at },
  ],
  audit: [],
};
const category: AdminCategoryPricing = {
  prices: [
    { id: id(10), planKey: "basic", categoryKey: "cafe-bakery", billingPeriod: "monthly", currency: "ETB", amount: 650, updatedAt: at },
    { id: id(11), planKey: "basic", categoryKey: "cafe-bakery", billingPeriod: "annual", currency: "ETB", amount: null, updatedAt: at },
    { id: id(12), planKey: "premium", categoryKey: "e-commerce", billingPeriod: "monthly", currency: "ETB", amount: null, updatedAt: at },
  ],
  checkout: [],
  customerCounts: [
    { planKey: "basic", categoryKey: "cafe-bakery", needsReview: false, customers: 2 },
    { planKey: "basic", categoryKey: null, needsReview: false, customers: 3 },
    { planKey: "basic", categoryKey: null, needsReview: true, customers: 1 },
    { planKey: "premium", categoryKey: "personal", needsReview: false, customers: 4 },
  ],
  audit: [],
};

test("defaults come from active ETB prices only, and an empty category uses the default", () => {
  assert.equal(defaultPriceFor(defaults, "basic", "monthly"), 750);
  assert.equal(defaultPriceFor(defaults, "premium", "annual"), undefined, "an inactive default price is not offered");
  assert.equal(effectiveCategoryPrice(750, ""), 750);
  assert.equal(effectiveCategoryPrice(750, "650"), 650);
  assert.equal(effectiveCategoryPrice(750, "abc"), 750, "an invalid entry is not treated as a price");
});

test("amount parsing accepts positive amounts with at most two decimals", () => {
  assert.equal(parseCategoryAmount(""), null);
  assert.equal(parseCategoryAmount(" 650.5 "), 650.5);
  assert.equal(parseCategoryAmount("0"), undefined);
  assert.equal(parseCategoryAmount("-5"), undefined);
  assert.equal(parseCategoryAmount("1.234"), undefined);
  assert.equal(parseCategoryAmount("1e3"), undefined);
});

test("only changed category prices are sent, and clearing a price sends null", () => {
  const original = categoryPriceDraftFrom(category);
  assert.equal(original["basic:cafe-bakery:monthly"], "650");
  assert.equal(original["basic:cafe-bakery:annual"], "");
  const unchanged = categoryPriceChanges(original, { ...original, "basic:cafe-bakery:monthly": "650.00" });
  assert.deepEqual(unchanged, { updates: [], invalid: [] }, "650 and 650.00 are the same price");
  const changed = categoryPriceChanges(original, { ...original, "basic:cafe-bakery:monthly": "", "basic:cafe-bakery:annual": "6500", "premium:e-commerce:monthly": "1,200" });
  assert.deepEqual(changed.updates, [
    { planKey: "basic", categoryKey: "cafe-bakery", billingPeriod: "monthly", amount: null },
    { planKey: "basic", categoryKey: "cafe-bakery", billingPeriod: "annual", amount: 6500 },
  ]);
  assert.deepEqual(changed.invalid, ["premium:e-commerce:monthly"]);
});

test("yearly saving compares the yearly price with twelve monthly payments", () => {
  assert.equal(yearlySavingPercent(750, 7500), 17);
  assert.equal(yearlySavingPercent(750, 9000), null);
  assert.equal(yearlySavingPercent(undefined, 7500), null);
});

test("warns where Business Plus would cost less than Professional for a website type", () => {
  const draft = { ...categoryPriceDraftFrom(category), "basic:e-commerce:monthly": "1600" };
  assert.deepEqual(priceOrderWarnings(defaults, draft), [{ categoryKey: "e-commerce", period: "monthly", professional: 1600, businessPlus: 1500 }]);
  assert.deepEqual(priceOrderWarnings(defaults, categoryPriceDraftFrom(category)), []);
});

test("active customers are broken down by website type, no type yet, and needs review", () => {
  assert.deepEqual(customerBreakdown(category, "basic"), { total: 6, byCategory: { restaurant: 0, "cafe-bakery": 2, personal: 0, "e-commerce": 0 }, noType: 3, needsReview: 1 });
  assert.equal(customerBreakdown(category, "free").total, 0);
});
