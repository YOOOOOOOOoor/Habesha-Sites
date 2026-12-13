import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { configureAdminPlan, configureRecurringPlanPrices } from "./subscriptionService.js";

// Recurring pricing takes explicit monthly and annual amounts (RecurringPlanPricingUpdateSchema). The fixed monthly
// premium derivation from 0067 was replaced; monthly_premium remains only as a historical column and new rows store NULL.
// Since 0068 Business Plus (premium) uses the same recurring monthly/annual pricing as the other commercial plans.

function pricingPool(existing: Array<Record<string, unknown>> = []) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  let serial = 0;
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
    calls.push({ sql, values });
    if (sql.startsWith("SELECT id,plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium")) return { rows: existing, rowCount: existing.length } as unknown as QueryResult<Row>;
    if (sql.startsWith("INSERT INTO public.customer_plan_prices")) {
      serial++;
      // VALUES($1 plan_key,'ETB',$2 billing_period,$3 amount,$4 is_active,'manual',NULL,$5 actor,$5 actor)
      return { rows: [{ id: `price-${serial}`, plan_key: values?.[0], currency: "ETB", billing_period: values?.[1], amount: values?.[2], is_active: values?.[3], yearly_price_mode: "manual", monthly_premium: null, created_at: new Date("2026-01-01Z"), updated_at: new Date("2026-01-01Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
    }
    if (sql.startsWith("INSERT INTO public.customer_plan_price_versions")) return { rows: [{ id: `version-${serial}` }], rowCount: 1 } as unknown as QueryResult<Row>;
    return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
  }, release() {} };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, calls };
}

const config = { yearlyAmount: 1200, monthlyAmount: 120, priceActive: true, reason: "Set recurring prices" };

test("recurring configuration stores the explicit monthly and annual prices in immutable versions", async () => {
  const mock = pricingPool();
  const result = await configureRecurringPlanPrices("basic", config, "admin-id", mock.getPool);
  assert.deepEqual(result.prices.map(price => [price.billingPeriod, price.amount, price.monthlyPremium]), [["monthly", 120, null], ["annual", 1200, null]]);
  const inserts = mock.calls.filter(call => call.sql.startsWith("INSERT INTO public.customer_plan_prices"));
  assert.deepEqual(inserts.map(call => [call.values?.[1], call.values?.[2]]), [["monthly", 120], ["annual", 1200]]);
  assert.ok(inserts.every(call => call.sql.includes("'manual',NULL")), "new recurring rows never write a derived monthly premium");
  const versions = mock.calls.filter(call => call.sql.startsWith("INSERT INTO public.customer_plan_price_versions"));
  assert.deepEqual(versions.map(call => [call.values?.[3], call.values?.[4], call.values?.[5], call.values?.[6]]), [["monthly", 120, null, true], ["annual", 1200, null, true]]);
});

test("monthly and annual amounts are stored independently", async () => {
  const first = pricingPool();
  const second = pricingPool();
  const yearlyChanged = await configureRecurringPlanPrices("basic", { ...config, yearlyAmount: 3600 }, "admin-id", first.getPool);
  const monthlyChanged = await configureRecurringPlanPrices("basic", { ...config, monthlyAmount: 150 }, "admin-id", second.getPool);
  assert.deepEqual(yearlyChanged.prices.map(price => [price.billingPeriod, price.amount]), [["monthly", 120], ["annual", 3600]]);
  assert.deepEqual(monthlyChanged.prices.map(price => [price.billingPeriod, price.amount]), [["monthly", 150], ["annual", 1200]]);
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

test("invalid monthly or annual inputs are rejected before catalog writes", async () => {
  for (const invalid of [{ yearlyAmount: 0 }, { monthlyAmount: 0 }, { monthlyAmount: -1 }, { yearlyAmount: 1200.001 }, { monthlyAmount: 10.005 }, { yearlyAmount: Number.NaN }]) {
    const mock = pricingPool();
    await assert.rejects(configureRecurringPlanPrices("basic", { ...config, ...invalid }, "admin-id", mock.getPool), error => error instanceof ApiError && error.code === "PLAN_PRICE_INVALID");
    assert.equal(mock.calls.length, 0);
  }
});

test("Business Plus uses recurring monthly and annual pricing and rejects new manual prices", async () => {
  const mock = pricingPool();
  const recurring = await configureRecurringPlanPrices("premium", { ...config, yearlyAmount: 12000, monthlyAmount: 1100 }, "admin-id", mock.getPool);
  assert.deepEqual(recurring.prices.map(price => [price.planKey, price.billingPeriod, price.amount]), [["premium", "monthly", 1100], ["premium", "annual", 12000]]);

  const statements: string[] = [];
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
    statements.push(sql);
    if (sql.startsWith("SELECT display_name,is_active,is_public FROM public.customer_plans")) return { rows: [{ display_name: "Business Plus", is_active: true, is_public: true }], rowCount: 1 } as unknown as QueryResult<Row>;
    return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
  }, release() {} };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await assert.rejects(
    configureAdminPlan("premium", { amount: 5000, currency: "ETB", billingPeriod: "manual", priceActive: true, planActive: true, isPublic: true, reason: "Business Plus manual price" }, "admin-id", () => pool),
    error => error instanceof ApiError && error.code === "PLAN_MANUAL_BILLING_UNSUPPORTED",
  );
  assert.equal(statements.some(sql => sql.startsWith("INSERT INTO public.customer_plan_prices") || sql.startsWith("UPDATE public.customer_plan_prices")), false);
});
