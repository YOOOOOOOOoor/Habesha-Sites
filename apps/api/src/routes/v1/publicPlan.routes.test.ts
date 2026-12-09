import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { createApp } from "../../app.js";

async function withServer(app: Express, run: (url: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address === "object");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("public plans endpoint returns configured plans and safe registry metadata without authentication", async () => {
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      if (sql.includes("FROM public.customer_plans")) return { rows: [
        { plan_key: "free", display_name: "Essential", is_active: true },
        { plan_key: "basic", display_name: "Professional", is_active: true },
        { plan_key: "premium", display_name: "Business Plus", is_active: true },
      ], rowCount: 3 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.customer_plan_entitlements")) return { rows: PLAN_ENTITLEMENT_FEATURES.flatMap(({ key, valueType }) => ["free", "basic", "premium"].map((plan_key) => ({
        plan_key, feature_key: key,
        value: key === "custom_pages" ? true : key === "advanced_design" ? true : key === "website_limit" ? plan_key === "premium" ? null : 1 : valueType === "boolean" ? plan_key === "premium" : null,
      }))), rowCount: PLAN_ENTITLEMENT_FEATURES.length * 3 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.customer_plan_prices")) return { rows: [
        { plan_key: "basic", currency: "ETB", billing_period: "monthly", amount: "120", promotion_id: "00000000-0000-4000-8000-000000000001", promotion_name: "Monthly offer", promotion_percentage: "10", promotion_starts_at: new Date("2026-01-01T00:00:00Z"), promotion_ends_at: new Date("2026-12-01T00:00:00Z"), upcoming_promotions: [{ id: "00000000-0000-4000-8000-000000000002", name: "Next offer", percentage: 20, startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2027-01-01T00:00:00.000Z" }] },
        { plan_key: "basic", currency: "ETB", billing_period: "annual", amount: "1200", promotion_id: null, promotion_name: null, promotion_percentage: null, promotion_starts_at: null, promotion_ends_at: null, upcoming_promotions: [] },
      ], rowCount: 2 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected query: ${sql}`);
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
    const response = await fetch(`${url}/api/v1/public/plans`);
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json() as { success: boolean; data: { pricing: Array<{ planKey: string; currency: string; billingPeriod: string; amount: number; promotion?: { status: string; discountAmount: number; finalAmount: number }; upcomingPromotions?: Array<{ status: string; baseAmount: number }> }>; plans: Array<{ planKey: string; features: Array<{ key: string; value: unknown }> }>; features: unknown[] } };
    assert.equal(body.success, true);
    const monthly = body.data.pricing.find(price => price.billingPeriod === "monthly");
    const yearly = body.data.pricing.find(price => price.billingPeriod === "annual");
    assert.equal(monthly?.amount, 120, "homepage monthly amount is the canonical fixed-premium price from the API");
    assert.equal(yearly?.amount, 1200, "yearly amount remains unchanged");
    assert.deepEqual(monthly?.promotion, { id: "00000000-0000-4000-8000-000000000001", name: "Monthly offer", planKey: "basic", billingPeriod: "monthly", status: "active", percentage: 10, baseAmount: 120, discountAmount: 12, finalAmount: 108, startsAt: "2026-01-01T00:00:00.000Z", endsAt: "2026-12-01T00:00:00.000Z" });
    assert.equal(monthly?.promotion?.status, "active");
    assert.equal(monthly?.upcomingPromotions?.[0]?.status, "scheduled");
    assert.deepEqual(body.data.plans.map(({ planKey }) => planKey), ["free", "basic", "premium"]);
    assert.equal(body.data.plans[0]?.features.find(({ key }) => key === "custom_pages")?.value, true);
    assert.equal(body.data.plans[2]?.features.find(({ key }) => key === "website_limit")?.value, null);
    assert.equal(body.data.features.length, PLAN_ENTITLEMENT_FEATURES.length);
    assert.equal(body.data.plans[0]?.isActive, true);
    assert.equal("overrides" in body.data, false);
    assert.equal("audit" in body.data, false);
  });
});
