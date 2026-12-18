import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseQueryExecutor } from "../database/pool.js";
import type { ResolvedEntitlements } from "../entitlements/entitlementService.js";
import { listCustomerTemporaryLimits } from "./customerTemporaryLimitsService.js";

const customerId = "00000000-0000-4000-8000-000000000001";
type Row = { feature_key: string; value: unknown; starts_at: string; expires_at: string; customer_user_id: string | null; status: "active" | "scheduled" };

function executorFor(rows: Row[], seen: unknown[][] = []) {
  return { query: async (_sql: string, values?: unknown[]) => { seen.push(values ?? []); return { rows }; } } as unknown as DatabaseQueryExecutor;
}
function resolverFor(planKey: ResolvedEntitlements["planKey"], sources: Record<string, ResolvedEntitlements["features"][number]["source"]>) {
  return async () => ({ planKey, planName: "Plan", resolvedAt: new Date().toISOString(), features: Object.entries(sources).map(([key, source]) => ({ key, value: 1, source, operational: true })) }) as ResolvedEntitlements;
}

test("temporary limits show the change in effect now and every scheduled one, without admin details", async () => {
  const seen: unknown[][] = [];
  const rows: Row[] = [
    { feature_key: "team_member_limit", value: 15, starts_at: "2026-12-01T00:00:00Z", expires_at: "2026-12-20T00:00:00Z", customer_user_id: customerId, status: "active" },
    { feature_key: "team_member_limit", value: 12, starts_at: "2026-11-01T00:00:00Z", expires_at: "2027-01-20T00:00:00Z", customer_user_id: null, status: "active" },
    { feature_key: "gallery_image_limit", value: 300, starts_at: "2027-01-05T00:00:00Z", expires_at: "2027-02-05T00:00:00Z", customer_user_id: null, status: "scheduled" },
    { feature_key: "not_a_feature", value: 1, starts_at: "2026-12-01T00:00:00Z", expires_at: "2027-12-20T00:00:00Z", customer_user_id: customerId, status: "active" },
  ];
  const limits = await listCustomerTemporaryLimits(executorFor(rows, seen), customerId, resolverFor("basic", { team_member_limit: "customer_override", gallery_image_limit: "plan" }));
  assert.deepEqual(seen[0], ["basic", customerId]);
  assert.deepEqual(limits, [
    { featureKey: "team_member_limit", value: 15, startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2026-12-20T00:00:00.000Z", status: "active" },
    { featureKey: "gallery_image_limit", value: 300, startsAt: "2027-01-05T00:00:00.000Z", endsAt: "2027-02-05T00:00:00.000Z", status: "scheduled" },
  ]);
  for (const limit of limits) assert.deepEqual(Object.keys(limit).sort(), ["endsAt", "featureKey", "startsAt", "status", "value"]);
});

test("temporary limits for Test Plan use Business Plus changes, and a change not in effect is hidden", async () => {
  const seen: unknown[][] = [];
  const rows: Row[] = [{ feature_key: "website_limit", value: 3, starts_at: "2026-12-01T00:00:00Z", expires_at: "2026-12-20T00:00:00Z", customer_user_id: null, status: "active" }];
  const limits = await listCustomerTemporaryLimits(executorFor(rows, seen), customerId, resolverFor("test_plan", { website_limit: "plan" }));
  assert.deepEqual(seen[0], ["premium", customerId]);
  assert.deepEqual(limits, []);
});
