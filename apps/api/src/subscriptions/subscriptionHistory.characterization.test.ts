import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { saveAdminPlanPrice } from "./subscriptionService.js";

const priceId = "00000000-0000-4000-8000-000000000004";
const priceVersionId = "00000000-0000-4000-8000-000000000005";
const adminId = "00000000-0000-4000-8000-000000000002";

test("legacy price edits cannot bypass fixed-premium pricing", async () => {
  const oldPrice = {
    id: priceId,
    plan_key: "basic",
    currency: "ETB",
    billing_period: "annual",
    amount: "300.00",
    is_active: true,
    created_at: new Date("2025-01-01T00:00:00Z"),
    updated_at: new Date("2025-01-01T00:00:00Z"),
  };
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      if (sql.includes("SELECT id,plan_key,currency,billing_period,amount,is_active,created_at,updated_at")) {
        return { rows: [oldPrice], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("UPDATE public.customer_plan_prices SET currency=$2")) {
        return { rows: [{ ...oldPrice, amount: "400.00", updated_by_user_id: adminId }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.customer_plan_price_versions")) {
        return { rows: [{ id: priceVersionId }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };

  await assert.rejects(saveAdminPlanPrice({
    planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 400,
    isActive: true, reason: "Use fixed-premium pricing configuration",
  }, adminId, priceId, () => pool), error => error instanceof Error && "code" in error && (error as { code: string }).code === "FIXED_PREMIUM_PRICING_REQUIRED");
  assert.equal(calls.some(({ sql }) => sql.startsWith("UPDATE public.customer_plan_prices SET currency=$2")), false, "the legacy edit route cannot bypass the fixed-premium calculation");
  assert.equal(calls.some(({ sql }) => sql.startsWith("INSERT INTO public.customer_plan_price_versions")), false);
  assert.equal(calls.at(-1)?.sql, "ROLLBACK");
  assert.equal(calls[0]?.sql, "BEGIN");
  assert.equal(calls.at(-1)?.sql, "ROLLBACK");
});
