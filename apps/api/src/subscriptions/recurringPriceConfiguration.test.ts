import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { configureAdminPlan, configureRecurringPlanPrices } from "./subscriptionService.js";

function pricingPool(existing: Array<Record<string, unknown>> = []) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  let serial = 0;
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
    calls.push({ sql, values });
    if (sql.startsWith("SELECT id,plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium")) return { rows: existing, rowCount: existing.length } as unknown as QueryResult<Row>;
    if (sql.startsWith("INSERT INTO public.customer_plan_prices")) {
      serial++;
      return { rows: [{ id: `price-${serial}`, plan_key: values?.[0], currency: "ETB", billing_period: values?.[1], amount: values?.[2], is_active: values?.[3], yearly_price_mode: "manual", monthly_premium: values?.[4], created_at: new Date("2026-01-01Z"), updated_at: new Date("2026-01-01Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
    }
    if (sql.startsWith("INSERT INTO public.customer_plan_price_versions")) return { rows: [{ id: `version-${serial}` }], rowCount: 1 } as unknown as QueryResult<Row>;
    return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
  }, release() {} };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, calls };
}

const config = { yearlyAmount: 1200, monthlyPremium: 20, priceActive: true, reason: "Set fixed monthly premium" };

test("fixed premium configuration stores yearly and derived monthly prices in immutable versions", async () => {
  const mock = pricingPool();
  const result = await configureRecurringPlanPrices("basic", config, "admin-id", mock.getPool);
  assert.deepEqual(result.prices.map(price => [price.billingPeriod, price.amount, price.monthlyPremium]), [["monthly", 120, 20], ["annual", 1200, 20]]);
  const inserts = mock.calls.filter(call => call.sql.startsWith("INSERT INTO public.customer_plan_prices"));
  assert.deepEqual(inserts.map(call => [call.values?.[1], call.values?.[2], call.values?.[4]]), [["monthly", 120, 20], ["annual", 1200, 20]]);
  const versions = mock.calls.filter(call => call.sql.startsWith("INSERT INTO public.customer_plan_price_versions"));
  assert.deepEqual(versions.map(call => call.values?.[5]), [20, 20]);
});

test("changing yearly price or premium changes the canonical monthly price", async () => {
  const first = pricingPool();
  const second = pricingPool();
  const yearlyChanged = await configureRecurringPlanPrices("basic", { ...config, yearlyAmount: 3600 }, "admin-id", first.getPool);
  const premiumChanged = await configureRecurringPlanPrices("basic", { ...config, monthlyPremium: 50 }, "admin-id", second.getPool);
  assert.equal(yearlyChanged.prices.find(price => price.billingPeriod === "monthly")?.amount, 320);
  assert.equal(premiumChanged.prices.find(price => price.billingPeriod === "monthly")?.amount, 150);
});

test("existing configured monthly records are retained as inactive history without rewriting their amounts", async () => {
  const old = { id: "legacy-monthly", plan_key: "basic", currency: "ETB", billing_period: "monthly", amount: "99.00", is_active: true, yearly_price_mode: "manual", monthly_premium: null };
  const mock = pricingPool([old]);
  await configureRecurringPlanPrices("basic", config, "admin-id", mock.getPool);
  const deactivate = mock.calls.find(call => call.sql.startsWith("UPDATE public.customer_plan_prices SET is_active=false"));
  assert.deepEqual(deactivate?.values, ["legacy-monthly", "admin-id"]);
  assert.equal(deactivate?.sql.includes("amount="), false);
  assert.deepEqual(old, { id: "legacy-monthly", plan_key: "basic", currency: "ETB", billing_period: "monthly", amount: "99.00", is_active: true, yearly_price_mode: "manual", monthly_premium: null });
});

test("invalid yearly or premium inputs are rejected before catalog writes", async () => {
  for (const invalid of [{ yearlyAmount: 0, monthlyPremium: 20 }, { yearlyAmount: 1200, monthlyPremium: -1 }, { yearlyAmount: 1200.001, monthlyPremium: 1 }]) {
    const mock = pricingPool();
    await assert.rejects(configureRecurringPlanPrices("basic", { ...config, ...invalid }, "admin-id", mock.getPool), error => error instanceof ApiError && error.code === "PLAN_PRICE_INVALID");
    assert.equal(mock.calls.some(call => call.sql.startsWith("INSERT INTO public.customer_plan_prices")), false);
  }
});

test("Business Plus remains manual and rejects recurring fixed-premium pricing", async () => {
  const mock = pricingPool();
  await assert.rejects(configureRecurringPlanPrices("premium", config, "admin-id", mock.getPool), error => error instanceof ApiError && error.code === "PLAN_RECURRING_PRICE_UNSUPPORTED");
  assert.equal(mock.calls.length, 0);
  const statements: string[] = [];
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
    statements.push(sql);
    if (sql.startsWith("SELECT display_name,is_active,is_public FROM public.customer_plans")) return { rows: [{ display_name: "Business Plus", is_active: true, is_public: true }], rowCount: 1 } as unknown as QueryResult<Row>;
    if (sql.startsWith("INSERT INTO public.customer_plan_prices")) return { rows: [{ id: "manual-price", plan_key: "premium", currency: "ETB", billing_period: "manual", amount: 5000, is_active: true, created_at: new Date("2026-01-01Z"), updated_at: new Date("2026-01-01Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
    if (sql.startsWith("INSERT INTO public.customer_plan_price_versions")) return { rows: [{ id: "manual-version" }], rowCount: 1 } as unknown as QueryResult<Row>;
    return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
  }, release() {} };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const manual = await configureAdminPlan("premium", { amount: 5000, currency: "ETB", billingPeriod: "manual", priceActive: true, planActive: true, isPublic: true, reason: "Business Plus manual price" }, "admin-id", () => pool);
  assert.equal(manual.price.billingPeriod, "manual");
  assert.equal(manual.price.amount, 5000);
  assert.ok(statements.some(sql => sql.startsWith("INSERT INTO public.customer_plan_price_versions")));
});
