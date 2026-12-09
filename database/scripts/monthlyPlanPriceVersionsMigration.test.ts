import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("monthly price version correction replaces only the outdated purchasable terms check", async () => {
  const sql = await readFile(new URL("../migrations/0051_monthly_plan_price_versions.sql", import.meta.url), "utf8");
  assert.match(sql, /pg_constraint/u);
  assert.match(sql, /pg_get_constraintdef\(constraint_row\.oid\) ILIKE '%purchasable%'/u);
  assert.match(sql, /pg_get_constraintdef\(constraint_row\.oid\) ILIKE '%billing_period%'/u);
  assert.match(sql, /cardinality\(matching_constraints\), 0\) <> 1/u);
  assert.match(sql, /DROP CONSTRAINT %I/u);
  assert.match(sql, /NOT purchasable/u);
  assert.match(sql, /plan_key IN \('free', 'basic'\) AND billing_period IN \('monthly', 'annual'\)/u);
  assert.match(sql, /plan_key = 'premium' AND billing_period = 'manual'/u);
  assert.match(sql, /amount > 0/u);
  assert.doesNotMatch(sql, /UPDATE public\.|DELETE FROM|TRUNCATE|DROP TABLE/u);
});
