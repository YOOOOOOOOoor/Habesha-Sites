import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanPricingAdmin } from "@habesha/contracts";
import { AdminPlanPricingCards } from "./AdminPlanPricingCards.js";

const pricing: PlanPricingAdmin = {
  plans: [
    { planKey: "free", displayName: "Essential", isActive: true, isPublic: true, assignmentCount: 8 },
    { planKey: "basic", displayName: "Professional", isActive: true, isPublic: true, assignmentCount: 2 },
    { planKey: "premium", displayName: "Business Plus", isActive: true, isPublic: false, assignmentCount: 1 },
  ],
  prices: [
    { id: "00000000-0000-4000-8000-000000000001", planKey: "free", currency: "ETB", billingPeriod: "monthly", amount: 100, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    { id: "00000000-0000-4000-8000-000000000002", planKey: "free", currency: "ETB", billingPeriod: "annual", amount: 1000, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    { id: "00000000-0000-4000-8000-000000000004", planKey: "premium", currency: "ETB", billingPeriod: "manual", amount: 12000, isActive: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  ],
  audit: [],
};

test("pricing cards show configured billing periods, missing prices, and manual Business Plus activation", () => {
  const html = renderToStaticMarkup(createElement(AdminPlanPricingCards, { pricing, onEdit: () => {}, showHistory: false, onToggleHistory: () => {} }));
  assert.ok(html.includes("Essential"));
  assert.ok(html.includes("Monthly"));
  assert.ok(html.includes("Yearly"));
  assert.ok(html.includes("Not configured"));
  assert.ok(html.includes("Unavailable until a yearly price is configured."));
  assert.ok(html.includes("Business Plus"));
  assert.ok(html.includes("Manual activation"));
  assert.ok(html.includes("Business Plus does not require recurring billing."));
  assert.ok(html.includes("View Business Plus pricing"));
  assert.ok(html.includes('aria-label="Recurring plan billing period"'));
  assert.ok(html.includes('aria-pressed="true"'));
  assert.ok(html.includes("Yearly price"));
  assert.equal(html.includes("Monthly price"), false, "the default yearly view does not render a second full price block");
  assert.ok(html.includes("xl:grid-cols-3"), "cards expand responsively from two columns to three");
  assert.ok(html.includes("dark:bg-emerald-950"), "status colors include a dark-mode palette");
  assert.equal(html.includes("legacy_free"), false);
});
