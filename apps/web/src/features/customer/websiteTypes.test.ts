import assert from "node:assert/strict";
import { test } from "node:test";
import type { CustomerAccountCategory, CustomerWebsiteTypes } from "@habesha/contracts";
import { businessTypeForCategory, categoryForBusinessType, reconcileTemplateSelection, startingMonthlyPrice, websiteTypeState } from "./websiteTypes";

const account = (patch: Partial<CustomerAccountCategory>): CustomerAccountCategory => ({ categoryKey: null, chosenAt: null, changes: [], source: null, needsReview: false, reviewCategories: [], ...patch });
const types = (accountCategory: CustomerAccountCategory | null): CustomerWebsiteTypes => ({
  accountCategory,
  types: [
    { categoryKey: "cafe-bakery", plans: [{ planKey: "basic", planName: "Professional", monthly: 650, annual: 6500 }, { planKey: "premium", planName: "Business Plus", monthly: 900, annual: null }] },
    { categoryKey: "restaurant", plans: [{ planKey: "basic", planName: "Professional", monthly: null, annual: 6000 }] },
    { categoryKey: "personal", plans: [] },
    { categoryKey: "e-commerce", plans: [] },
  ],
});

test("the onboarding business type maps to this website's type both ways", () => {
  assert.equal(categoryForBusinessType("cafe"), "cafe-bakery");
  assert.equal(categoryForBusinessType(undefined), "cafe-bakery");
  assert.equal(categoryForBusinessType("e-commerce"), "e-commerce");
  assert.equal(businessTypeForCategory("cafe-bakery"), "cafe");
  assert.equal(businessTypeForCategory("restaurant"), "restaurant");
});

test("each website can choose any of the four types regardless of the legacy account category", () => {
  const expected = { allowed: ["restaurant", "cafe-bakery", "personal", "e-commerce"] as const };
  assert.deepEqual(websiteTypeState(types(null)), expected);
  assert.deepEqual(websiteTypeState(types(account({ categoryKey: "restaurant" }))), expected);
  assert.deepEqual(websiteTypeState(types(account({ needsReview: true, reviewCategories: ["cafe-bakery", "personal"] }))), expected);
  for (const chosen of expected.allowed) assert.deepEqual(reconcileTemplateSelection(websiteTypeState(types(account({ categoryKey: "restaurant" }))), chosen), { keep: true });
});

test("starting price is the lowest monthly equivalent for the selected website type", () => {
  assert.equal(startingMonthlyPrice(types(null), "cafe-bakery"), 650);
  assert.equal(startingMonthlyPrice(types(null), "restaurant"), 500);
  assert.equal(startingMonthlyPrice(types(null), "personal"), undefined);
  assert.equal(startingMonthlyPrice(undefined, "personal"), undefined);
});
