import assert from "node:assert/strict";
import test from "node:test";
import type { CustomerSubscriptionSummary, PaymentRequest } from "@habesha/contracts";
import { accountPricing, accountTypeBadge, bestYearlySaving, paymentPriceBasis, paymentWebsiteType, planYearlySaving, renewalPriceChange, temporaryLimitTag, temporaryLimitText, websiteTypePricing, yearlySavingPercent } from "./billingPresentation.js";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

test("account type badge names the type, a review, or no type yet", () => {
  assert.equal(accountTypeBadge(undefined), undefined);
  assert.equal(accountTypeBadge(null), "No website type yet");
  assert.equal(accountTypeBadge({ categoryKey: "cafe-bakery", chosenAt: "2026-12-18T00:00:00.000Z", source: "customer_confirmed", needsReview: false, reviewCategories: [], changes: [] } as never), "Café & Bakery account");
  assert.equal(accountTypeBadge({ categoryKey: null, chosenAt: null, source: "migration", needsReview: true, reviewCategories: ["restaurant", "personal"], changes: [] } as never), "Website type being reviewed");
});

test("account prices leave out closed periods and keep offers in the catalog shape", () => {
  const { pricing, isClosed } = accountPricing([
    { id: id(1), planKey: "basic", currency: "ETB", billingPeriod: "monthly", amount: 100, checkoutAvailable: false },
    { id: id(2), planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 1000, checkoutAvailable: true, accountCategoryKey: "restaurant", priceSource: "category", defaultAmount: 900,
      promotion: { id: id(3), name: "Launch", percentage: 10, discountAmount: 100, finalAmount: 900, startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2027-01-01T00:00:00.000Z" } },
  ]);
  assert.equal(isClosed("basic", "monthly"), true);
  assert.equal(isClosed("basic", "annual"), false);
  assert.equal(pricing.length, 1);
  assert.deepEqual(Object.keys(pricing[0]!).sort(), ["amount", "billingPeriod", "currency", "planKey", "promotion"]);
  assert.equal(pricing[0]!.promotion?.status, "active");
  assert.equal(pricing[0]!.promotion?.baseAmount, 1000);
});

test("yearly saving compares a year of monthly payments with the yearly price", () => {
  assert.equal(yearlySavingPercent(100, 1000), 17);
  assert.equal(yearlySavingPercent(100, 1200), undefined);
  assert.equal(yearlySavingPercent(undefined, 1000), undefined);
  const pricing = websiteTypePricing({ categoryKey: "personal", plans: [{ planKey: "basic", planName: "Professional", monthly: 100, annual: 1000 }, { planKey: "premium", planName: "Business Plus", monthly: 300, annual: 2400 }, { planKey: "free", planName: "Essential", monthly: null, annual: 100 }] });
  assert.equal(pricing.length, 5);
  assert.equal(planYearlySaving(pricing, "free"), undefined);
  assert.equal(bestYearlySaving(pricing, ["free", "basic", "premium"]), 33);
});

test("renewal notice appears only when the next price differs from the price paid", () => {
  const summary = { subscription: { status: "active", expiresAt: "2027-01-18T00:00:00.000Z", cancellationScheduled: false } } as unknown as CustomerSubscriptionSummary;
  const paid = { amount: 650, currency: "ETB", accountCategoryKey: "restaurant" } as PaymentRequest;
  const next = { planKey: "basic" as const, currency: "ETB", billingPeriod: "monthly", amount: 750 };
  assert.deepEqual(renewalPriceChange(summary, paid, next), { paidAmount: 650, nextAmount: 750, currency: "ETB", renewsAt: "2027-01-18T00:00:00.000Z", offer: undefined });
  assert.equal(renewalPriceChange(summary, paid, { ...next, amount: 650 }), undefined);
  assert.equal(renewalPriceChange({ subscription: { ...summary.subscription, cancellationScheduled: true } } as unknown as CustomerSubscriptionSummary, paid, next), undefined);
  assert.equal(renewalPriceChange(summary, undefined, next), undefined);
  assert.equal(paymentWebsiteType(paid), "restaurant");
  assert.equal(paymentWebsiteType({ pricingSnapshot: { accountCategoryKey: "personal" } } as PaymentRequest), "personal");
  assert.equal(paymentPriceBasis({ accountCategoryKey: "restaurant", pricingSnapshot: { priceSource: "category" } } as PaymentRequest), "Restaurant · Restaurant price");
  assert.equal(paymentPriceBasis({ accountCategoryKey: "cafe-bakery", pricingSnapshot: { priceSource: "default" } } as PaymentRequest), "Café & Bakery · default price");
  assert.equal(paymentPriceBasis({ accountCategoryKey: "personal", pricingSnapshot: null } as PaymentRequest), "Personal");
  assert.equal(paymentPriceBasis({ websiteId: "00000000-0000-4000-8000-000000000001", pricingSnapshot: { websiteCategoryKey:"e-commerce", priceSource:"category" } } as PaymentRequest), "E-commerce · E-commerce price");
  assert.equal(paymentPriceBasis({ accountCategoryKey: null, pricingSnapshot: null } as PaymentRequest), "Not recorded (default price)");
});

test("temporary changes read as plain dates", () => {
  const format = (value: string) => value.slice(0, 10);
  const active = { featureKey: "team_member_limit" as const, value: 15, startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2026-12-21T00:00:00.000Z", status: "active" as const };
  assert.equal(temporaryLimitText(active, format), "15 until 2026-12-21");
  assert.equal(temporaryLimitText({ ...active, value: null, status: "scheduled", startsAt: "2027-01-05T00:00:00.000Z", endsAt: "2027-02-05T00:00:00.000Z" }, format), "Unlimited from 2027-01-05 to 2027-02-05");
  assert.equal(temporaryLimitTag(active, Date.parse("2026-12-18T00:00:00.000Z")), "Ends in 3 days");
  assert.equal(temporaryLimitTag(active, Date.parse("2026-12-20T00:00:00.000Z")), "Ends tomorrow");
});
