import assert from "node:assert/strict";
import test from "node:test";
import type { ManagedDatabasePool, DatabaseClient } from "../database/pool.js";
import type { QueryResult } from "pg";
import { getPlatformAnalytics } from "./platformAnalyticsService.js";

function fixture() {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      let rows: Record<string, unknown>[] = [];
      if (sql.includes("AS bucket FROM bounds")) rows = [{ start: new Date("2026-01-01T00:00:00Z"), now: new Date("2026-06-20T12:00:00Z"), end_at: new Date("2026-06-21T00:00:00Z"), bucket: values?.[0] === "all" ? "month" : "day" }];
      else if (sql.includes("created_websites")) rows = [{ customers: "8", active: "5", invited: "2", new_customers: "3", websites: "7", published: "3", unpublished: "3", suspended: "1", created_websites: "2" }];
      else if (sql.includes("WITH bounds AS (SELECT $1::timestamptz start_at")) rows = [{ date: "2026-06-20", customers: 3, websites: 2, revenue: [{ currency: "ETB", amount: 200 }] }];
      else if (sql.includes("expired_annual")) rows = [{ essential: "1", professional: "2", business_plus: "1", in_grace: "3", expired_annual: "1", deactivated_plus: "1", approaching: "1", pending_changes: "2", activations: "1", renewals: "2" }];
      else if (sql.includes("verified AS (SELECT id,plan_key,method")) rows = [{ payments: "2", averages: [{ currency: "ETB", amount: 150 }], totals: [{ currency: "ETB", amount: 300 }], by_plan: [{ plan: "free", currency: "ETB", amount: 100, payments: 1 }], by_method: [{ method: "cash", currency: "ETB", amount: 200, payments: 1 }] }];
      else if (sql.includes("FROM public.activity_events")) rows = [{ id: "event-1", actor: "Customer", action: "website.owner_invitation_accepted", resource: "website", resource_id: "site-1", occurred_at: new Date("2026-06-20T10:00:00Z"), reason: null }];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    }, release() {},
  };
  return { calls, pool: { async connect() { return client; }, async end() {} } as ManagedDatabasePool };
}

test("platform analytics applies UTC period boundaries and separates lifetime counts from period totals", async () => {
  const f = fixture();
  const result = await getPlatformAnalytics("30d", f.pool);
  assert.equal(result.customers.total, 8);
  assert.equal(result.customers.newInPeriod, 3);
  assert.equal(result.websites.total, 7);
  assert.equal(result.websites.createdInPeriod, 2);
  assert.equal(result.websites.published, 3);
  assert.equal(result.websites.unpublished, 3);
  assert.equal(result.websites.suspended, 1);
  assert.equal(result.subscriptions.inGrace, 3);
  assert.equal(result.period.timezone, "UTC");
  assert.match(f.calls[1]!.sql, /platform_role='client'/u);
  assert.match(f.calls[1]!.sql, /published_version_id IS NULL\) unpublished/u);
  assert.match(f.calls[1]!.sql, /published_version_id IS NOT NULL/u);
  assert.match(f.calls[1]!.sql, /WHERE status='suspended'/u);
});

test("platform analytics uses lifecycle expiry, verified payment snapshots, currency groups and cash records", async () => {
  const f = fixture();
  const result = await getPlatformAnalytics("all", f.pool);
  const subscriptionSql = f.calls.find((call) => call.sql.includes("expired_annual"))!.sql;
  const revenueSql = f.calls.find((call) => call.sql.includes("verified AS (SELECT id,plan_key,method"))!.sql;
  assert.match(subscriptionSql, /subscription_expires_at>transaction_timestamp\(\)/u);
  assert.match(subscriptionSql, /subscription_state='manually_deactivated'/u);
  assert.match(subscriptionSql, /subscription_state='grace'[\s\S]*interval '168 hours'/u);
  assert.match(revenueSql, /status='approved' AND p\.reviewed_at/u);
  assert.match(revenueSql, /FROM public\.admin_cash_payments/u);
  assert.doesNotMatch(revenueSql, /customer_plan_prices/u);
  assert.equal(result.revenue.totalByCurrency[0]?.amount, 300);
  assert.equal(result.revenue.byMethod[0]?.method, "cash");
  assert.equal(result.period.bucket, "month");
  assert.equal(result.activity[0]?.action, "website.owner_invitation_accepted");
  assert.equal("reason" in (result.activity[0] ?? {}), false);
  assert.doesNotMatch(f.calls.find((call) => call.sql.includes("FROM public.activity_events"))!.sql, /metadata->>'reason'|payment_audit_events[\s\S]*\.reason|customer_subscription_events[\s\S]*\.reason/u);
});
