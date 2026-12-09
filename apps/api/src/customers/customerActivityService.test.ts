import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { customerActivitySql, listAdminCustomerActivity } from "./customerActivityService.js";

const customerId = "00000000-0000-4000-8000-000000000001";
const occurredAt = "2026-11-26T09:00:00.000Z";

function fixture(activityRow?: Record<string, unknown>, customerExists = true) {
  const statements: string[] = [];
  const valuesSeen: unknown[][] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      statements.push(sql);
      valuesSeen.push(values ?? []);
      const rows = sql.includes("SELECT 1 FROM public.users")
        ? customerExists ? [{ one: 1 }] : []
        : activityRow ? [activityRow] : [{ total_items: 0, events: [], categories: [] }];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, statements, valuesSeen };
}

test("customer activity combines every established source and returns globally paginated results", async () => {
  const item = { id: "activity:ev-2:payment_review", source: "payment_review", category: "cbe", label: "cbe payment approved", actor: "Admin", reason: null, occurredAt };
  const mock = fixture({ total_items: "25", events: [item], categories: ["Cash", "Customer", "cbe", "Editing", "Plan", "Subscription", "Trial"] });
  const result = await listAdminCustomerActivity(customerId, {
    q: "admin", category: "cbe", from: "2026-11-26T00:00:00.000Z", to: "2026-11-27T00:00:00.000Z", limit: 10, offset: 10,
  }, mock.getPool);
  assert.equal(result.totalItems, 25);
  assert.equal(result.page, 2);
  assert.equal(result.totalPages, 3);
  assert.equal(result.hasPrevious, true);
  assert.equal(result.hasNext, true);
  assert.deepEqual(result.events, [item]);
  assert.ok(mock.statements[1]?.includes("FROM public.activity_events"));
  for (const table of ["customer_editing_access_audit_events", "admin_cash_payments", "customer_payment_requests", "customer_plan_change_requests", "customer_account_audit_events", "customer_subscription_events", "customer_plan_assignment_events", "customer_subscription_periods", "customer_trial_audit_events"]) {
    assert.ok(mock.statements[1]?.includes(`public.${table}`), `${table} is in combined activity SQL`);
  }
  assert.match(customerActivitySql, /FROM filtered ORDER BY occurred_at DESC,source ASC,event_id DESC,event_type ASC LIMIT \$6 OFFSET \$7/u);
  assert.match(customerActivitySql, /SELECT count\(\*\)::int FROM filtered/u);
  assert.match(customerActivitySql, /strpos\(lower\(label\),lower\(\$2\)\)>0/u);
  assert.ok(customerActivitySql.indexOf("filtered AS (") < customerActivitySql.indexOf("page AS ("), "filters and total calculation precede page selection");
  assert.ok(mock.valuesSeen[1]?.includes("admin"));
  assert.ok(mock.valuesSeen[1]?.includes("cbe"));
});

test("customer activity gives accurate metadata for an empty match and an offset past the end", async () => {
  const mock = fixture({ total_items: "0", events: [], categories: [] });
  const result = await listAdminCustomerActivity(customerId, { limit: 10, offset: 100 }, mock.getPool);
  assert.deepEqual(result.events, []);
  assert.equal(result.totalItems, 0);
  assert.equal(result.totalPages, 0);
  assert.equal(result.hasNext, false);
  assert.equal(result.hasPrevious, false);
  assert.deepEqual(result.categories, []);
});

test("customer activity rejects invalid pagination and filters and hides unknown customers", async () => {
  const mock = fixture(undefined, false);
  await assert.rejects(listAdminCustomerActivity(customerId, { limit: 101 }, mock.getPool));
  await assert.rejects(listAdminCustomerActivity(customerId, { from: "not-a-date" }, mock.getPool));
  await assert.rejects(listAdminCustomerActivity(customerId, {}, mock.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
  assert.equal(mock.statements.filter(sql => sql.includes("WITH raw_activity")).length, 0);
});
