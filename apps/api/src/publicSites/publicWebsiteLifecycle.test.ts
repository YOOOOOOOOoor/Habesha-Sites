import assert from "node:assert/strict";
import { test } from "node:test";
import { PUBLIC_WEBSITE_ACCESS_SQL, PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL } from "./publicWebsiteLifecycle.js";

test("public access includes active paid terms and exactly 168 hours of paid grace", () => {
  assert.match(PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL, /subscription_state='active'[\s\S]*subscription_expires_at>transaction_timestamp\(\)/u);
  assert.match(PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL, /subscription_state IN \('active','grace'\)[\s\S]*subscription_expires_at<=transaction_timestamp\(\)[\s\S]*subscription_expires_at\+interval '168 hours'>transaction_timestamp\(\)/u);
  assert.match(PUBLIC_WEBSITE_ACCESS_SQL, /site\.status='active'/u);
  assert.match(PUBLIC_WEBSITE_ACCESS_SQL, /site\.expires_at>transaction_timestamp\(\)/u);
  assert.match(PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL, /account\.is_active=true/u);
});

test("trial public access expires at its own boundary and receives no paid grace", () => {
  assert.match(PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL, /trial_state='active'[\s\S]*trial_expires_at>transaction_timestamp\(\)/u);
  assert.doesNotMatch(PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL, /trial_expires_at\+interval/u);
});
