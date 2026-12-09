import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { CustomerSubscriptionHistoryQuerySchema, CustomerSubscriptionHistoryResponseSchema } from "@habesha/contracts";
import { listCustomerSubscriptionHistory } from "./customerSubscriptionHistoryService.js";

const customerId = "00000000-0000-4000-8000-000000000001";
const eventId = "00000000-0000-4000-8000-000000000002";
const periodId = "00000000-0000-4000-8000-000000000003";
const trialId = "00000000-0000-4000-8000-000000000004";

function historyPool(rows: Record<string, unknown>[]) {
  let sql = "";
  let values: unknown[] = [];
  let released = false;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string, args?: unknown[]) {
      sql = statement; values = args ?? [];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() { released = true; },
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, get sql() { return sql; }, get values() { return values; }, wasReleased: () => released };
}

test("customer history consolidates actual records with period price snapshots and trial audit details", async () => {
  const rows = [
    {
      id: eventId, source: "subscription_event", event_type: "renewed", occurred_at: "2026-03-01T10:00:00.000Z", effective_at: null, detail: null,
      plan_key: "basic", plan_name: "Professional", billing_period: "annual", previous_plan_key: null, new_plan_key: null,
      subscription_period: { id: periodId, planKey: "basic", planName: "Professional", billingPeriod: "annual", startedAt: "2026-03-01T10:00:00.000Z", endsAt: "2027-03-01T10:00:00.000Z", purchasedAt: "2026-03-01T09:00:00.000Z", sourceKind: "payment", priceSnapshot: { amount: 250, currency: "ETB", billingPeriod: "annual" } },
      trial: null,
    },
    {
      id: trialId, source: "trial_audit", event_type: "trial_regranted", occurred_at: "2026-02-01T10:00:00.000Z", effective_at: null, detail: null,
      plan_key: "basic", plan_name: "Professional", billing_period: null, previous_plan_key: null, new_plan_key: null,
      subscription_period: null, trial: { action: "regranted", startedAt: "2026-02-01T10:00:00.000Z", expiresAt: "2026-03-01T10:00:00.000Z", endedAt: null, durationSeconds: 2419200, planKey: "basic", planName: "Professional", configurationVersionId: "00000000-0000-4000-8000-000000000005" },
    },
    {
      id: "00000000-0000-4000-8000-000000000006", source: "subscription_event", event_type: "downgrade_scheduled", occurred_at: "2026-01-20T10:00:00.000Z", effective_at: "2026-03-01T10:00:00.000Z", detail: "Customer scheduled a downgrade to free at paid period end.",
      plan_key: "basic", plan_name: null, billing_period: null, previous_plan_key: null, new_plan_key: null, subscription_period: null, trial: null,
    },
    {
      id: "00000000-0000-4000-8000-000000000007", source: "plan_assignment", event_type: "plan_changed", occurred_at: "2026-01-10T10:00:00.000Z", effective_at: null, detail: null,
      plan_key: "basic", plan_name: null, billing_period: null, previous_plan_key: "free", new_plan_key: "basic", subscription_period: null, trial: null,
    },
  ];
  const mock = historyPool(rows);
  const result = await listCustomerSubscriptionHistory(customerId, {}, mock.getPool);
  assert.deepEqual(result.events.map((event) => event.eventType), ["renewed", "trial_regranted", "downgrade_scheduled", "plan_changed"]);
  assert.deepEqual(result.events.map((event) => event.status), ["completed", "completed", "scheduled", "completed"]);
  assert.equal(result.events[0]?.subscriptionPeriod?.priceSnapshot?.amount, 250);
  assert.equal(result.events[0]?.subscriptionPeriod?.planName, "Professional");
  assert.equal(result.events[1]?.trial?.durationSeconds, 2419200);
  assert.equal(result.events[2]?.planName, null);
  assert.equal(result.events[2]?.effectiveAt, "2026-03-01T10:00:00.000Z");
  assert.match(result.events[2]?.detail ?? "", /downgrade to free/u);
  assert.equal(result.events[3]?.previousPlanKey, "free");
  assert.equal(result.events[3]?.newPlanKey, "basic");
  assert.equal(result.hasNext, false);
  assert.equal(mock.values[0], customerId);
  assert.equal(mock.values[1], 26);
  assert.match(mock.sql, /ORDER BY occurred_at DESC,id DESC,source ASC/u);
  assert.match(mock.sql, /assignment\.request_id=event\.plan_change_request_id/u);
  assert.match(mock.sql, /NOT EXISTS \([\s\S]*event\.plan_change_request_id=assignment\.request_id/u);
  assert.equal(mock.wasReleased(), true);
  assert.doesNotThrow(() => CustomerSubscriptionHistoryResponseSchema.parse(result));
});

test("customer history uses stable offset pagination and reports a following page", async () => {
  const rows = Array.from({ length: 3 }, (_, index) => {
    const id = "00000000-0000-4000-8000-" + String(index + 10).padStart(12, "0");
    const startedAt = "2026-03-0" + (3 - index) + "T00:00:00.000Z";
    return {
      id, source: "subscription_period", event_type: "period_recorded", occurred_at: startedAt,
      plan_key: "basic", plan_name: "Professional", billing_period: "monthly", previous_plan_key: null, new_plan_key: null,
      subscription_period: { id, planKey: "basic", planName: "Professional", billingPeriod: "monthly", startedAt, endsAt: null, purchasedAt: null, sourceKind: "legacy_inferred", priceSnapshot: null },
      trial: null,
    };
  });
  const mock = historyPool(rows);
  const result = await listCustomerSubscriptionHistory(customerId, { limit: 2, offset: 4 }, mock.getPool);
  assert.equal(result.events.length, 2);
  assert.equal(result.hasNext, true);
  assert.equal(result.limit, 2);
  assert.equal(result.offset, 4);
  assert.deepEqual(mock.values, [customerId, 3, 4]);
});

test("all persisted subscription lifecycle types retain their meaning and scheduled state", async () => {
  const cases: Array<[string, "completed" | "scheduled" | "cancelled"]> = [
    ["activated", "completed"], ["renewed", "completed"], ["upgraded", "completed"], ["grace_started", "completed"],
    ["expired", "completed"], ["business_plus_activated", "completed"], ["business_plus_deactivated", "completed"],
    ["business_plus_reactivated", "completed"], ["cancellation_scheduled", "scheduled"], ["cancellation_reactivated", "completed"],
    ["downgrade_scheduled", "scheduled"], ["downgrade_cancelled", "cancelled"], ["downgraded", "completed"],
    ["billing_period_switch_scheduled", "scheduled"], ["billing_period_switched", "completed"],
  ];
  const rows = cases.map(([event_type], index) => ({
    id: "00000000-0000-4000-8000-" + String(index + 100).padStart(12, "0"),
    source: "subscription_event", event_type, occurred_at: "2026-03-01T10:00:00.000Z",
    effective_at: null, detail: null, plan_key: "basic", plan_name: null, billing_period: null,
    previous_plan_key: null, new_plan_key: null, subscription_period: null, trial: null,
  }));
  const result = await listCustomerSubscriptionHistory(customerId, {}, historyPool(rows).getPool);
  assert.deepEqual(result.events.map((event) => [event.eventType, event.status]), cases);
});

test("customer history accepts empty history and tolerates missing legacy snapshots", async () => {
  const empty = await listCustomerSubscriptionHistory(customerId, {}, historyPool([]).getPool);
  assert.deepEqual(empty, { events: [], hasNext: false, limit: 25, offset: 0 });
  const legacy = historyPool([{
    id: periodId, source: "subscription_period", event_type: "period_recorded", occurred_at: "2020-01-01T00:00:00.000Z",
    plan_key: "legacy_free", plan_name: "Unpaid draft", billing_period: null, previous_plan_key: null, new_plan_key: null,
    subscription_period: { id: periodId, planKey: "legacy_free", planName: "Unpaid draft", billingPeriod: null, startedAt: "2020-01-01T00:00:00.000Z", endsAt: null, purchasedAt: null, sourceKind: "legacy_inferred", priceSnapshot: null },
    trial: null,
  }]);
  const result = await listCustomerSubscriptionHistory(customerId, {}, legacy.getPool);
  assert.equal(result.events[0]?.subscriptionPeriod?.priceSnapshot, null);
  assert.equal(result.events[0]?.billingPeriod, null);
  assert.doesNotThrow(() => CustomerSubscriptionHistoryResponseSchema.parse(result));
});

test("history query contract bounds pagination and rejects customer identity input", () => {
  assert.deepEqual(CustomerSubscriptionHistoryQuerySchema.parse({ limit: "10", offset: "20" }), { limit: 10, offset: 20 });
  assert.deepEqual(CustomerSubscriptionHistoryQuerySchema.parse({}), { limit: 25, offset: 0 });
  assert.equal(CustomerSubscriptionHistoryQuerySchema.safeParse({ customerId }).success, false);
  assert.equal(CustomerSubscriptionHistoryQuerySchema.safeParse({ limit: 101 }).success, false);
});
