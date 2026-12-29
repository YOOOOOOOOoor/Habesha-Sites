import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration=await readFile(new URL("../migrations/0094_website_scoped_billing.sql",import.meta.url),"utf8");

test("website billing migration scopes new records and preserves legacy account history",()=>{
  for(const table of ["customer_plan_change_requests","customer_payment_requests","admin_cash_payments","customer_subscription_events","customer_subscriptions","customer_subscription_periods"])assert.match(migration,new RegExp(`ALTER TABLE public\\.${table}[\\s\\S]{0,250}website_id`,"u"));
  assert.match(migration,/legacy_website_cutoff_at=transaction_timestamp\(\)/u);
  // Only account-wide (website-less) subscriptions may carry the cutoff.
  assert.match(migration,/CHECK\(website_id IS NULL OR legacy_website_cutoff_at IS NULL\)/u);
  assert.match(migration,/COALESCE\(lifecycle\.subscription_expires_at,period\.ends_at\)/u);
  assert.match(migration,/CREATE TABLE public\.customer_legacy_subscription_websites/u);
  assert.match(migration,/website\.created_at<=subscription\.legacy_website_cutoff_at/u);
  assert.match(migration,/owner\.role='owner'/u);
  assert.match(migration,/GRANT SELECT ON public\.customer_legacy_subscription_websites/u);
  assert.doesNotMatch(migration,/UPDATE public\.customer_(payment_requests|subscription_periods|subscription_events)[\s\S]{0,300}SET website_id/u);
  assert.doesNotMatch(migration,/INSERT INTO public\.customer_(payment_requests|subscription_periods|subscription_events)/u);
  assert.match(migration,/customer_subscriptions_legacy_customer_unique/u);
  assert.match(migration,/customer_subscriptions_website_unique/u);
});

test("0095 points the signup trigger at the account-subscription index 0094 created",async()=>{
  const signup=await readFile(new URL("../migrations/0095_customer_signup_legacy_subscription.sql",import.meta.url),"utf8");
  assert.match(migration,/customer_subscriptions_legacy_customer_unique\s+ON public\.customer_subscriptions\(customer_id\) WHERE website_id IS NULL/u);
  assert.match(signup,/FUNCTION public\.initialize_customer_account_subscription\(\)/u);
  assert.match(signup,/ON CONFLICT\(customer_id\) WHERE website_id IS NULL DO NOTHING/u);
});
