import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateBillingPeriodEnd } from "./billingPeriod.js";

test("monthly billing follows calendar months and clamps month-end dates", () => {
  assert.equal(calculateBillingPeriodEnd("2026-01-31T12:34:56.789Z", "monthly").toISOString(), "2026-02-28T12:34:56.789Z");
  assert.equal(calculateBillingPeriodEnd("2026-03-31T12:34:56.789Z", "monthly").toISOString(), "2026-04-30T12:34:56.789Z");
});

test("yearly billing handles leap day using the half-open period end boundary", () => {
  assert.equal(calculateBillingPeriodEnd("2024-02-29T05:06:07.008Z", "yearly").toISOString(), "2025-02-28T05:06:07.008Z");
  assert.equal(calculateBillingPeriodEnd("2024-02-29T05:06:07.008Z", "annual").toISOString(), "2025-02-28T05:06:07.008Z");
  assert.equal(calculateBillingPeriodEnd("2024-02-28T00:00:00.000Z", "yearly").toISOString(), "2025-02-28T00:00:00.000Z");
});

test("calendar billing arithmetic is timezone-stable and rejects unsupported periods", () => {
  assert.equal(calculateBillingPeriodEnd("2026-01-15T23:30:00-05:00", "monthly").toISOString(), "2026-02-16T04:30:00.000Z");
  assert.throws(() => calculateBillingPeriodEnd("2026-01-01T00:00:00Z", "manual"), RangeError);
  assert.throws(() => calculateBillingPeriodEnd("not-a-date", "monthly"), RangeError);
});
