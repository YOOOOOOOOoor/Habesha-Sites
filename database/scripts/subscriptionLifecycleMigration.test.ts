import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const url = new URL("../migrations/0028_subscription_lifecycle_and_renewals.sql", import.meta.url);

test("subscription lifecycle migration adds renewal periods and audited lifecycle events without rewriting customer records", async () => {
  const sql = await readFile(url, "utf8");
  assert.match(sql, /ADD COLUMN subscription_started_at/u);
  assert.match(sql, /ADD COLUMN subscription_expires_at/u);
  assert.match(sql, /customer_subscription_events/u);
  assert.match(sql, /'renewal'/u);
  assert.match(sql, /'manually_deactivated'/u);
  assert.match(sql, /configure_period/u);
  assert.match(sql, /SET amount=CASE price\.plan_key WHEN 'free' THEN 100 WHEN 'basic' THEN 300 WHEN 'premium' THEN 500 END/u);
  assert.doesNotMatch(sql, /DELETE FROM public\.(users|customer_plan_assignments|customer_payment_requests|customer_notifications)/u);
  assert.doesNotMatch(sql, /TRUNCATE\s/u);
});
