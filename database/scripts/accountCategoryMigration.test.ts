import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { BUILT_IN_TEMPLATE_ACCOUNT_CATEGORIES } from "@habesha/contracts";

const read = () => readFile(new URL("../migrations/0086_category_pricing_and_account_category.sql", import.meta.url), "utf8");

test("0086 seeds every category price empty so today's prices keep applying", async () => {
  const sql = await read();
  assert.match(sql, /CREATE TABLE public\.customer_plan_category_prices/u);
  assert.match(sql, /amount numeric\(12,2\) CHECK \(amount IS NULL OR amount > 0\)/u, "an empty price is NULL, never zero");
  assert.match(sql, /SELECT plan\.plan_key, category\.key, period\.key, NULL/u, "seeded rows carry no amount");
  assert.match(sql, /WHERE plan\.plan_key IN \('free','basic','premium'\)/u, "Test Plan and the unpaid draft plan get no category prices");
  assert.match(sql, /UNIQUE \(plan_key, category_key, billing_period, currency\)/u);
  assert.match(sql, /ON CONFLICT ON CONSTRAINT customer_plan_category_prices_unique DO NOTHING/u);
  assert.doesNotMatch(sql, /UPDATE public\.customer_plan_prices|DELETE FROM public\.customer_plan_prices/u, "default plan prices are untouched");
});

test("0086 adds monthly and yearly checkout availability, open by default", async () => {
  const sql = await read();
  assert.match(sql, /ADD COLUMN monthly_checkout_enabled boolean NOT NULL DEFAULT true/u);
  assert.match(sql, /ADD COLUMN annual_checkout_enabled boolean NOT NULL DEFAULT true/u);
});

test("0086 stores one category per account with a chosen date and an empty change history", async () => {
  const sql = await read();
  assert.match(sql, /CREATE TABLE public\.customer_account_categories/u);
  assert.match(sql, /customer_id uuid PRIMARY KEY/u, "one row, so one category, per account");
  assert.match(sql, /category_changes jsonb NOT NULL DEFAULT '\[\]'::jsonb CHECK \(jsonb_typeof\(category_changes\) = 'array'\)/u);
  assert.match(sql, /CHECK \(\(category_key IS NULL\) = \(chosen_at IS NULL\)\)/u);
  assert.match(sql, /CHECK \(NOT needs_review OR category_key IS NULL\)/u, "accounts under review keep default pricing");
});

test("0086 payment requests keep the category and price used at submission", async () => {
  const sql = await read();
  assert.match(sql, /ALTER TABLE public\.customer_payment_requests\s+ADD COLUMN account_category_key text/u);
  assert.match(sql, /ADD COLUMN category_price_id uuid REFERENCES public\.customer_plan_category_prices\(id\)/u);
  assert.match(sql, /RAISE EXCEPTION 'payment category snapshots are immutable'/u);
});

test("0086 maps every built-in template to the same category as the API", async () => {
  const sql = await read();
  const fn = sql.slice(sql.indexOf("CREATE FUNCTION public.website_account_category"), sql.indexOf("CREATE FUNCTION public.backfill_customer_account_categories"));
  for (const [templateId, category] of Object.entries(BUILT_IN_TEMPLATE_ACCOUNT_CATEGORIES)) {
    const line = fn.split("\n").find((entry) => entry.includes(`'${templateId}'`));
    assert.ok(line, `${templateId} is classified`);
    assert.match(line!, new RegExp(`THEN '${category}'`, "u"), `${templateId} → ${category}`);
  }
  assert.match(fn, /WHEN draft\.catalog_template_id IS NULL THEN 'cafe-bakery'/u, "drafts from before 0070 were Café content");
});

test("0086 account migration groups accounts and can be run again safely", async () => {
  const sql = await read();
  const fn = sql.slice(sql.indexOf("CREATE FUNCTION public.backfill_customer_account_categories"), sql.indexOf("DO $$"));
  assert.match(fn, /RETURNS TABLE\(single_category_accounts integer, assigned_now integer, no_website_accounts integer, needs_review_accounts integer\)/u);
  assert.match(fn, /scan\.website_count > 0 AND cardinality\(scan\.categories\) = 1 AND scan\.categories\[1\] IS NOT NULL/u, "one category: assigned automatically");
  assert.match(fn, /scan\.website_count > 0 AND \(cardinality\(scan\.categories\) > 1 OR scan\.categories\[1\] IS NULL\)/u, "several or unknown categories: flagged for review");
  assert.match(fn, /'migration', true, array_remove\(scan\.categories, NULL\)/u);
  assert.equal((fn.match(/ON CONFLICT \(customer_id\) DO NOTHING/gu) ?? []).length, 2, "existing accounts are never overwritten");
  assert.doesNotMatch(fn, /UPDATE public\.customer_account_categories account\s+SET category_key/u, "a re-run never changes a chosen category");
  assert.match(fn, /DROP TABLE IF EXISTS pg_temp\.account_category_scan/u, "a second run in the same session works");
  assert.match(sql, /RAISE NOTICE 'Account categories: % with one category \(% assigned now\), % without websites, % need admin review'/u);
  assert.doesNotMatch(sql, /UPDATE public\.(websites|website_drafts|customer_subscriptions|customer_payment_requests)\b/u, "websites, subscriptions and payments are not rewritten");
});

test("0087 adds immutable admin audit trails and dates migrated categories from the first website", async () => {
  const sql = await readFile(new URL("../migrations/0087_category_pricing_admin_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE public\.customer_plan_checkout_audit_events/u);
  assert.match(sql, /CREATE TABLE public\.customer_account_category_audit_events/u);
  assert.match(sql, /BEFORE UPDATE OR DELETE ON public\.customer_plan_checkout_audit_events/u);
  assert.match(sql, /BEFORE UPDATE ON public\.customer_account_category_audit_events/u);
  assert.match(sql, /WHERE account\.customer_id = first_site\.user_id AND account\.source = 'migration' AND account\.category_key IS NOT NULL/u, "only categories the migration set are re-dated");
  const fn = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.backfill_customer_account_categories()"));
  assert.match(fn, /COALESCE\(scan\.first_website_at, clock_timestamp\(\)\)/u);
  assert.match(fn, /ON CONFLICT \(customer_id\) DO NOTHING/u, "re-runs still never change a chosen category");
  assert.doesNotMatch(fn, /UPDATE public\.customer_account_categories account\s+SET category_key/u);
  assert.doesNotMatch(sql, /UPDATE public\.(customer_plan_prices|customer_plan_category_prices|customer_payment_requests|customer_subscriptions)\b/u);
});
