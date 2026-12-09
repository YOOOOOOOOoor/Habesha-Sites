import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migrationUrl = new URL("../migrations/0013_customer_plans_and_onboarding.sql", import.meta.url);
const passwordResetMigrationUrl = new URL("../migrations/0014_customer_password_reset_tokens.sql", import.meta.url);
const entitlementMigrationUrl = new URL("../migrations/0015_plan_entitlement_engine.sql", import.meta.url);
const planManagementMigrationUrl = new URL("../migrations/0016_customer_plan_management.sql", import.meta.url);
const planPriceAuditIntegrityMigrationUrl = new URL("../migrations/0017_enforce_plan_price_audit_plan_match.sql", import.meta.url);
const paymentAndPublicationMigrationUrl = new URL("../migrations/0018_payments_and_publication_controls.sql", import.meta.url);
const planAvailabilityAuditMigrationUrl = new URL("../migrations/0023_plan_availability_audit.sql", import.meta.url);

test("customer plan migration seeds extensible plans and preserves valid existing assignments", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.customer_plans/u);
  assert.match(sql, /VALUES \('free', 'Free', 1\), \('basic', 'Basic', 1\), \('premium', 'Premium', NULL\)/u);
  assert.match(sql, /INSERT INTO public\.customer_plan_assignments[\s\S]*?ON CONFLICT \(user_id\) DO NOTHING/u);
  assert.match(sql, /IF NEW\.platform_role = 'client'[\s\S]*?VALUES \(NEW\.id, 'free'\)/u);
  assert.match(sql, /CREATE TRIGGER users_assign_free_plan_after_insert[\s\S]*?AFTER INSERT ON public\.users/u);
});

test("customer onboarding migration persists validated progress and request-idempotency records", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /onboarding_step smallint NOT NULL DEFAULT 1/u);
  assert.match(sql, /onboarding_data jsonb NOT NULL DEFAULT '\{\}'::jsonb/u);
  assert.match(sql, /onboarding_status IN \('pending', 'complete'\)/u);
  assert.match(sql, /CREATE TABLE public\.customer_website_creation_requests/u);
  assert.match(sql, /PRIMARY KEY \(user_id, request_fingerprint\)/u);
  assert.match(sql, /request_fingerprint ~ '\^\[0-9a-f\]\{64\}\$'/u);
});

test("customer password reset migration stores only token hashes with expiry and one-time-use state", async () => {
  const sql = await readFile(passwordResetMigrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.customer_password_reset_tokens/u);
  assert.match(sql, /token_hash text PRIMARY KEY/u);
  assert.match(sql, /token_hash ~ '\^\[0-9a-f\]\{64\}\$'/u);
  assert.match(sql, /expires_at timestamptz NOT NULL/u);
  assert.match(sql, /used_at timestamptz/u);
  assert.match(sql, /customer_password_reset_tokens_user_fk[\s\S]*?REFERENCES public\.users/u);
});

test("plan entitlement migration seeds existing website limits and immutable auditable overrides", async () => {
  const sql = await readFile(entitlementMigrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.customer_plan_entitlements/u);
  assert.match(sql, /SELECT plan_key, 'website_limit', COALESCE\(to_jsonb\(website_limit\)/u);
  assert.match(sql, /\('custom_pages', 'free', 'false'::jsonb\), \('custom_pages', 'basic', 'true'::jsonb\), \('custom_pages', 'premium', 'true'::jsonb\)/u);
  assert.match(sql, /\('advanced_design', 'free', 'true'::jsonb\), \('advanced_design', 'basic', 'true'::jsonb\), \('advanced_design', 'premium', 'true'::jsonb\)/u);
  assert.match(sql, /\('remove_branding', 'free', 'false'::jsonb\), \('remove_branding', 'basic', 'false'::jsonb\), \('remove_branding', 'premium', 'true'::jsonb\)/u);
  assert.match(sql, /\('visitor_analytics', 'free', 'false'::jsonb\), \('visitor_analytics', 'basic', 'false'::jsonb\), \('visitor_analytics', 'premium', 'true'::jsonb\)/u);
  assert.match(sql, /\('customer_reviews', 'free', 'false'::jsonb\), \('customer_reviews', 'basic', 'false'::jsonb\), \('customer_reviews', 'premium', 'true'::jsonb\)/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_entitlement_overrides/u);
  assert.match(sql, /starts_at timestamptz NOT NULL[\s\S]*?expires_at timestamptz NOT NULL/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_entitlement_audit_events/u);
  assert.match(sql, /CREATE TRIGGER customer_plan_entitlement_audit_immutable[\s\S]*?BEFORE UPDATE OR DELETE/u);
  assert.match(sql, /'team_member_limit', 'premium', 'null'::jsonb/u);
});

test("plan management migration adds separate pricing, request and assignment history without payment or subscription state", async () => {
  const sql = await readFile(planManagementMigrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.customer_plan_prices/u);
  assert.match(sql, /currency char\(3\)[\s\S]*?billing_period text[\s\S]*?amount numeric/u);
  assert.match(sql, /WHERE is_active/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_pricing_audit_events/u);
  assert.match(sql, /BEFORE UPDATE OR DELETE ON public\.customer_plan_pricing_audit_events/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_change_requests/u);
  assert.match(sql, /WHERE status IN \('pending','awaiting_payment'\)/u);
  assert.match(sql, /CREATE TABLE public\.customer_plan_assignment_events/u);
  assert.doesNotMatch(sql, /CREATE TABLE public\.(subscriptions|payments)/u);
  assert.doesNotMatch(sql, /DELETE FROM public\.(websites|website_drafts)/u);
});

test("plan availability migration adds a forward-only admin audit without changing plan settings", async () => {
  const sql = await readFile(planAvailabilityAuditMigrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.customer_plan_availability_audit_events/u);
  assert.match(sql, /admin_user_id uuid NOT NULL REFERENCES public\.users/u);
  assert.match(sql, /previous_is_active boolean NOT NULL[\s\S]*?is_active boolean NOT NULL[\s\S]*?reason text NOT NULL/u);
  assert.match(sql, /REFERENCES public\.customer_plans\(plan_key\)/u);
  assert.match(sql, /CREATE TRIGGER customer_plan_availability_audit_immutable[\s\S]*?BEFORE UPDATE OR DELETE/u);
  assert.doesNotMatch(sql, /UPDATE public\.customer_plans|DELETE FROM public\.customer_plans|DROP TABLE/u);
});

test("forward migration enforces that pricing audit price and plan identify the same price row", async () => {
  const sql = await readFile(planPriceAuditIntegrityMigrationUrl, "utf8");
  assert.match(sql, /ADD CONSTRAINT customer_plan_prices_id_plan_key_unique UNIQUE \(id, plan_key\)/u);
  assert.match(sql, /FOREIGN KEY \(price_id, plan_key\)[\s\S]*REFERENCES public\.customer_plan_prices \(id, plan_key\)/u);
  assert.match(sql, /ON UPDATE RESTRICT ON DELETE RESTRICT/u);
  // The composite FK accepts a matching (price id, plan key) pair and rejects a
  // valid price id paired with any other plan key at PostgreSQL constraint time.
  assert.doesNotMatch(sql, /DROP CONSTRAINT|DELETE FROM/u);
});

test("payment and publishing migration snapshots price terms and keeps receipts private and auditable", async () => {
  const sql = await readFile(paymentAndPublicationMigrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.payment_accounts/u);
  assert.doesNotMatch(sql, /INSERT INTO public\.payment_accounts[\s\S]*?account_number/u);
  assert.match(sql, /CREATE TABLE public\.payment_receipts/u);
  assert.match(sql, /customer_id uuid NOT NULL REFERENCES public\.users/u);
  assert.match(sql, /storage_key text NOT NULL UNIQUE/u);
  assert.match(sql, /CREATE TABLE public\.customer_payment_requests/u);
  assert.match(sql, /plan_change_request_id uuid NOT NULL REFERENCES public\.customer_plan_change_requests/u);
  assert.match(sql, /billing_period text NOT NULL[\s\S]*?amount numeric\(12,2\) NOT NULL[\s\S]*?currency char\(3\) NOT NULL/u);
  assert.match(sql, /FOREIGN KEY \(price_id, plan_key\) REFERENCES public\.customer_plan_prices\(id, plan_key\)/u);
  assert.match(sql, /WHERE status = 'pending'/u);
  assert.match(sql, /CREATE TABLE public\.payment_audit_events/u);
  assert.match(sql, /payment_audit_immutable BEFORE UPDATE OR DELETE/u);
  assert.match(sql, /payment_account_audit_immutable BEFORE UPDATE OR DELETE/u);
  assert.match(sql, /INSERT INTO public\.platform_settings\(setting_key, setting_value\) VALUES \('publication_approval_required', false\)/u);
  assert.doesNotMatch(sql, /DROP TABLE|DELETE FROM public\.(users|websites|customer_plan_assignments)/u);
});
