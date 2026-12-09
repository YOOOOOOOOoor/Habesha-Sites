import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migration = await readFile(new URL("../migrations/0047_subscription_controls.sql", import.meta.url), "utf8");
const correction = await readFile(new URL("../migrations/0048_optional_free_downgrade_price.sql", import.meta.url), "utf8");

test("0047 stores independent cancellation, downgrade, and billing schedules on canonical subscriptions", () => {
  assert.match(migration, /ALTER TABLE public\.customer_subscriptions[\s\S]*cancel_at_period_end[\s\S]*scheduled_downgrade_plan_key[\s\S]*scheduled_billing_period/u);
  assert.match(migration, /customer_subscriptions_cancellation_state_check/u);
  assert.match(migration, /customer_subscriptions_downgrade_state_check/u);
  assert.match(migration, /customer_subscriptions_billing_switch_state_check/u);
  assert.match(migration, /customer_plan_configuration_versions/u);
  assert.match(migration, /customer_plan_price_versions/u);
});

test("0047 appends audit event types and does not rewrite subscription or payment history", () => {
  assert.match(migration, /cancellation_scheduled[\s\S]*cancellation_reactivated[\s\S]*downgrade_scheduled[\s\S]*billing_period_switched/u);
  assert.doesNotMatch(migration, /\b(?:UPDATE|DELETE\s+FROM)\s+public\.(?:customer_lifecycles|customer_subscriptions|customer_subscription_periods|customer_subscription_events|customer_payment_requests|admin_cash_payments)\b/iu);
});

test("0048 permits an Essential downgrade with its configuration snapshot and no fabricated price",()=>{
  assert.match(correction,/DROP CONSTRAINT customer_subscriptions_downgrade_state_check/u);
  assert.match(correction,/scheduled_downgrade_plan_key='free'[\s\S]*scheduled_downgrade_price_version_id IS NULL[\s\S]*scheduled_downgrade_billing_period IS NULL/u);
  assert.match(correction,/scheduled_downgrade_price_version_id IS NOT NULL AND scheduled_downgrade_billing_period IS NOT NULL/u);
  assert.doesNotMatch(correction,/\b(?:UPDATE|DELETE\s+FROM)\s+public\.(?:customer_lifecycles|customer_subscriptions|customer_subscription_periods|customer_subscription_events|customer_payment_requests|admin_cash_payments)\b/iu);
});
