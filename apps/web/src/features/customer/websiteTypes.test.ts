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

test("the onboarding business type maps to the account's website type both ways", () => {
  assert.equal(categoryForBusinessType("cafe"), "cafe-bakery");
  assert.equal(categoryForBusinessType(undefined), "cafe-bakery");
  assert.equal(categoryForBusinessType("e-commerce"), "e-commerce");
  assert.equal(businessTypeForCategory("cafe-bakery"), "cafe");
  assert.equal(businessTypeForCategory("restaurant"), "restaurant");
});

test("a new account chooses from all four types and must confirm; a typed account is locked to its type", () => {
  assert.deepEqual(websiteTypeState(types(null)), { locked: null, allowed: ["restaurant", "cafe-bakery", "personal", "e-commerce"], needsConfirmation: true, underReview: false });
  assert.deepEqual(websiteTypeState(types(account({ categoryKey: "restaurant" }))), { locked: "restaurant", allowed: ["restaurant"], needsConfirmation: false, underReview: false });
  assert.deepEqual(websiteTypeState(types(account({ needsReview: true, reviewCategories: ["cafe-bakery", "personal"] }))), { locked: null, allowed: ["cafe-bakery", "personal"], needsConfirmation: false, underReview: true });
});

test("the starting price is the lowest monthly price, using a twelfth of the yearly price when there is no monthly price", () => {
  assert.equal(startingMonthlyPrice(types(null), "cafe-bakery"), 650);
  assert.equal(startingMonthlyPrice(types(null), "restaurant"), 500);
  assert.equal(startingMonthlyPrice(types(null), "personal"), undefined);
  assert.equal(startingMonthlyPrice(undefined, "personal"), undefined);
});

test("a design from another type is dropped with a friendly explanation", () => {
  const cafeAccount = websiteTypeState(types(account({ categoryKey: "cafe-bakery" })));
  assert.deepEqual(reconcileTemplateSelection(cafeAccount, "cafe-bakery"), { keep: true });
  const other = reconcileTemplateSelection(cafeAccount, "restaurant");
  assert.equal(other.keep, false);
  assert.match(other.notice ?? "", /That design is for Restaurant websites\. Your account is set up for Café & Bakery websites/u);
  assert.deepEqual(reconcileTemplateSelection(websiteTypeState(types(null)), "restaurant"), { keep: true }, "a new account can start from any type");
});
