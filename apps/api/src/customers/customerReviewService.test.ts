import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { readCustomerReviewPhoto } from "./customerReviewService.js";

test("review photo reads enforce the customer_reviews entitlement before loading the asset", async () => {
  const statements: string[] = [];
  const executor = {
    async query(sql: string) {
      statements.push(sql);
      if (sql.includes("FROM public.customer_plan_assignments")) return { rows: [{ plan_key: "free", display_name: "Free" }], rowCount: 1 };
      if (sql.includes("FROM public.customer_subscriptions subscription")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM public.customer_plan_entitlement_overrides")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM public.customer_plan_entitlements")) {
        return { rows: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "customer_reviews" ? false : valueType === "boolean" ? true : null })), rowCount: PLAN_ENTITLEMENT_FEATURES.length };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as DatabaseQueryExecutor;
  const pool = { connect: async () => ({ ...executor, release() {} }) } as unknown as Pick<ManagedDatabasePool, "connect">;
  const storage = { read: async () => { throw new Error("Storage must not be accessed for a denied feature."); } } as never;

  await assert.rejects(
    readCustomerReviewPhoto("customer-id", "photo-id", storage, () => pool),
    (error: unknown) => error instanceof ApiError && error.code === "PLAN_FEATURE_DISABLED",
  );
  assert.equal(statements.some((sql) => sql.includes("FROM public.media_assets")), false);
});
