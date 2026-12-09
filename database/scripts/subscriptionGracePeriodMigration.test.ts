import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migration = await readFile(new URL("../migrations/0046_subscription_grace_period.sql", import.meta.url), "utf8");

test("0046 adds grace to both existing subscription state constraints without rewriting history", () => {
  assert.match(migration, /customer_lifecycles_subscription_state_check[\s\S]*'active','grace','expired'/u);
  assert.match(migration, /customer_subscriptions_status_check[\s\S]*'active','grace','expired'/u);
  assert.match(migration, /customer_lifecycles_subscription_expiry_idx[\s\S]*subscription_state IN \('active','grace'\)/u);
  assert.doesNotMatch(migration, /\b(?:UPDATE|DELETE\s+FROM)\s+public\.(?:customer_lifecycles|customer_subscriptions|customer_subscription_periods|customer_subscription_events)\b/iu);
});

test("0046 allows immutable grace-start history and grace notifications", () => {
  assert.match(migration, /'activated','renewed','grace_started','expired'/u);
  assert.match(migration, /'subscription_grace_started'/u);
  assert.match(migration, /'plan_request_decided','plan_payment_needed','payment_approved'/u);
});
