import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("pricing and promotions migration is additive and preserves immutable purchase records", async () => {
  const sql = await readFile(new URL("../migrations/0050_pricing_promotions.sql", import.meta.url), "utf8");
  assert.match(sql, /yearly_price_mode text NOT NULL DEFAULT 'manual'/u);
  assert.match(sql, /ADD COLUMN pricing_snapshot jsonb/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_promotions/u);
  assert.match(sql, /percentage numeric\(5,2\) NOT NULL CHECK \(percentage > 0 AND percentage <= 100\)/u);
  assert.match(sql, /CHECK \(ends_at > starts_at\)/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_promotion_audit_events/u);
  assert.match(sql, /reject_payment_pricing_snapshot_mutation/u);
  assert.doesNotMatch(sql, /UPDATE public\.customer_plan_price_versions|UPDATE public\.customer_subscription_periods|UPDATE public\.customer_payment_requests\s+SET/u);
  assert.doesNotMatch(sql, /DELETE FROM/u);
});
