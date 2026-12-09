import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("temporary review availability enables only the customer_reviews entitlement for the three active plans", async () => {
  const sql = await readFile(new URL("../migrations/0030_customer_reviews_all_plans.sql", import.meta.url), "utf8");
  assert.match(sql, /UPDATE public\.customer_plan_entitlements/u);
  assert.match(sql, /SET value = 'true'::jsonb/u);
  assert.match(sql, /WHERE feature_key = 'customer_reviews'/u);
  assert.match(sql, /plan_key IN \('free', 'basic', 'premium'\)/u);
  assert.doesNotMatch(sql, /UPDATE public\.customer_plan_entitlements[\s\S]*?WHERE[^;]*feature_key <> 'customer_reviews'/u);
  assert.match(sql, /temporary testing availability/i);
  assert.match(sql, /Business Plus-only policy/i);
});
