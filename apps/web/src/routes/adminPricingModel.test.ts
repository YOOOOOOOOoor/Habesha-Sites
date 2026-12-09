import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanPricingAdmin } from "@habesha/contracts";
import { buildCommercialPlanCards, commercialPlanNames, recurringPriceForPeriod } from "./adminPricingModel.js";

test("pricing management presents only the three commercial names and maps stable internal keys", () => {
  const pricing: PlanPricingAdmin = {
    plans: [
      { planKey: "free", displayName: "Essential", isActive: true, isPublic: true, assignmentCount: 6 },
      { planKey: "basic", displayName: "Professional", isActive: true, isPublic: true, assignmentCount: 1 },
      { planKey: "premium", displayName: "Business Plus", isActive: true, isPublic: true, assignmentCount: 0 },
    ],
    prices: [
      { id: "00000000-0000-4000-8000-000000000001", planKey: "free", currency: "ETB", billingPeriod: "annual", amount: 100, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      { id: "00000000-0000-4000-8000-000000000002", planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 400, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      { id: "00000000-0000-4000-8000-000000000004", planKey: "free", currency: "ETB", billingPeriod: "monthly", amount: 12, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      { id: "00000000-0000-4000-8000-000000000005", planKey: "basic", currency: "ETB", billingPeriod: "monthly", amount: 45, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      { id: "00000000-0000-4000-8000-000000000003", planKey: "basic", currency: "ETB", billingPeriod: "august", amount: 100, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    ], audit: [],
  };
  const cards = buildCommercialPlanCards(pricing);
  assert.equal(cards.length, 3);
  assert.deepEqual(cards.map((card) => card.commercialName), ["Essential", "Professional", "Business Plus"]);
  assert.deepEqual(Object.values(commercialPlanNames), ["Essential", "Professional", "Business Plus"]);
  assert.equal(cards[1]?.currentPrices[0]?.amount, 400);
  assert.equal(cards[1]?.otherActivePrices[0]?.billingPeriod, "august");
  assert.equal(cards[2]?.currentPrices.length, 0);
  assert.equal(cards.some((card) => card.commercialName === "free" || card.commercialName === "basic" || card.commercialName === "premium"), false);
  for (const card of cards.filter(item => item.planKey === "free" || item.planKey === "basic")) {
    assert.equal(recurringPriceForPeriod(card.currentPrices, "annual")?.billingPeriod, "annual");
    assert.equal(typeof recurringPriceForPeriod(card.currentPrices, "monthly")?.amount, "number");
  }
});
