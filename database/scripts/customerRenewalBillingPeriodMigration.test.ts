import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../migrations/0056_customer_renewal_billing_period.sql", import.meta.url), "utf8");

test("0056 adds a mutable renewal preference without changing immutable period snapshots", () => {
  assert.match(migration, /ADD COLUMN renewal_billing_period text/u);
  assert.match(migration, /scheduled_billing_period, period\.billing_period/u);
  assert.match(migration, /period\.id = subscription\.current_period_id/u);
  assert.match(migration, /CHECK \(renewal_billing_period IS NULL OR renewal_billing_period IN/u);
  assert.doesNotMatch(migration, /UPDATE public\.customer_subscription_periods|DELETE\s+FROM\s+public\.customer_subscription_periods/iu);
});
