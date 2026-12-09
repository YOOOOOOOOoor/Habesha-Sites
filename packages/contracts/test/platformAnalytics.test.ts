import assert from "node:assert/strict";
import test from "node:test";
import { PlatformAnalyticsRangeSchema, PlatformAnalyticsSchema } from "../src/platformAnalytics.js";

test("platform analytics accepts only supported period ranges", () => {
  for (const range of ["7d", "30d", "90d", "year", "all"]) assert.equal(PlatformAnalyticsRangeSchema.parse(range), range);
  assert.equal(PlatformAnalyticsRangeSchema.safeParse("365d").success, false);
});

test("platform analytics response contract validates UTC boundaries", () => {
  const empty = { date: "2026-06-20", customers: 0, websites: 0, revenue: [] };
  const response = { range: "30d", period: { start: "2026-05-22T00:00:00.000Z", end: "2026-06-21T00:00:00.000Z", timezone: "UTC", bucket: "day" }, customers: { total: 0, active: 0, invited: 0, newInPeriod: 0, trend: [empty] }, websites: { total: 0, published: 0, unpublished: 0, suspended: 0, createdInPeriod: 0, trend: [empty] }, subscriptions: { essential: 0, professional: 0, businessPlus: 0, inGrace: 0, expiredAnnual: 0, manuallyDeactivatedBusinessPlus: 0, approachingExpiration: 0, pendingPlanChanges: 0, activationsInPeriod: 0, renewalsInPeriod: 0, cancellationsInPeriod: 0, distribution: [] }, revenue: { verifiedPayments: 0, averageByCurrency: [], trend: [], byPlan: [], byMethod: [], totalByCurrency: [], comparisonByCurrency: [] }, paymentPerformance: { pending: 0, approved: 0, rejected: 0, approvalRate: null }, activity: [] };
  assert.equal(PlatformAnalyticsSchema.parse(response).period.timezone, "UTC");
  assert.equal(PlatformAnalyticsSchema.safeParse({ ...response, period: { ...response.period, timezone: "local" } }).success, false);
});
