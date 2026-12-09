import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migration = await readFile(new URL("../migrations/0044_account_subscription_periods.sql", import.meta.url), "utf8");
const cashPaymentMigration = await readFile(new URL("../migrations/0024_customer_lifecycle_trials.sql", import.meta.url), "utf8");
const backfillFixture = await readFile(new URL("./fixtures/0044_backfill_legacy_data.sql", import.meta.url), "utf8");

test("0044 snapshots an existing immutable cash payment without rewriting its history", () => {
  assert.match(cashPaymentMigration,/FUNCTION public\.prevent_admin_cash_payment_history_mutation\(\)[\s\S]*RAISE EXCEPTION 'admin cash payment history is immutable'/u);
  assert.match(cashPaymentMigration,/CREATE TRIGGER admin_cash_payment_immutable BEFORE UPDATE OR DELETE ON public\.admin_cash_payments/u);
  assert.match(backfillFixture,/INSERT INTO public\.admin_cash_payments\(id,customer_id,plan_change_request_id,plan_key,price_id,amount,currency,accepted_by_user_id,paid_at,note,reference\)/u);
  assert.match(backfillFixture,/VALUES \('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000008','50000000-0000-4000-8000-000000000004','basic','80000000-0000-4000-8000-000000000001',300\.00,'ETB','10000000-0000-4000-8000-000000000001',transaction_timestamp\(\)-interval '10 days','Synthetic cash payment\.','SYNTHETIC-CASH-001'\)/u);

  assert.doesNotMatch(migration,/\b(?:UPDATE|DELETE\s+FROM)\s+public\.admin_cash_payments\b/iu);
  assert.doesNotMatch(migration,/ALTER TABLE public\.admin_cash_payments ADD COLUMN/iu);
  assert.match(migration,/INSERT INTO public\.customer_plan_price_versions\(source_price_id,source_cash_payment_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at\)\s+SELECT cash\.price_id,cash\.id,cash\.plan_key,cash\.currency,NULL,cash\.amount,false,'legacy_cash_terms_partial',cash\.paid_at\s+FROM public\.admin_cash_payments cash/u);
  assert.match(migration,/FOREIGN KEY\(source_cash_payment_id,source_price_id,plan_key\)\s+REFERENCES public\.admin_cash_payments\(id,price_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(cash_payment_id,customer_id,plan_key\) REFERENCES public\.admin_cash_payments\(id,customer_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(price_version_id,cash_payment_id,plan_key\) REFERENCES public\.customer_plan_price_versions\(id,source_cash_payment_id,plan_key\)/u);
  assert.match(migration,/LEFT JOIN public\.customer_plan_price_versions cash_version ON cash_version\.source_cash_payment_id=cash\.id/u);
  assert.doesNotMatch(migration,/cash\.price_version_id/u);
});

test("0044 introduces one account subscription and immutable period/configuration/price history", () => {
  assert.match(migration,/customer_id uuid NOT NULL UNIQUE REFERENCES public\.users/u);
  assert.match(migration,/CREATE TABLE public\.customer_subscription_periods/u);
  assert.match(migration,/customer_subscription_periods_immutable/u);
  assert.match(migration,/customer_plan_configuration_versions_immutable/u);
  assert.match(migration,/customer_plan_price_versions_immutable/u);
  assert.match(migration,/customer_subscription_period_adjustments_immutable/u);
  assert.match(migration,/FOREIGN KEY\(current_period_id,id\)/u);
  assert.match(migration,/FOREIGN KEY\(subscription_id,customer_id\)/u);
  assert.match(migration,/users_initialize_customer_subscription_after_insert/u);
});

test("0044 preserves August as an unresolved payment exception without synthesizing dates", () => {
  assert.match(migration,/payment\.billing_period='august'/u);
  assert.match(migration,/approved_payment_without_subscription_event/u);
  assert.match(migration,/period_dates','unknown'/u);
  assert.doesNotMatch(migration,/UPDATE public\.customer_payment_requests[\s\S]*billing_period\s*=\s*'annual'/u);
});

test("0044 marks migration 0028 dates as inferred and keeps manual Business Plus open ended", () => {
  assert.match(migration,/migration_0028_inferred/u);
  assert.match(migration,/source_kind='manual'/u);
  assert.match(migration,/ends_at timestamptz/u);
  assert.match(migration,/CHECK\(ends_at IS NULL OR ends_at > started_at\)/u);
  assert.match(migration,/event\.event_type IN \('activated','renewed','business_plus_activated','business_plus_reactivated'\)/u);
  assert.match(migration,/Expiry\/deactivation are lifecycle events on an existing period/u);
});

test("0044 does not propagate subscription expiry into website expiry", () => {
  assert.doesNotMatch(migration,/UPDATE public\.websites[\s\S]*subscription_expires_at/u);
});

test("0044 infers an active legacy interval even when older history exists, without duplicating its match", () => {
  assert.match(migration,/period\.subscription_id=sub\.id AND period\.plan_key=assignment\.plan_key AND period\.started_at=lifecycle\.subscription_started_at AND period\.ends_at=lifecycle\.subscription_expires_at/u);
  assert.match(migration,/max\(existing\.sequence_number\)\+1[\s\S]*WHERE existing\.subscription_id=sub\.id/u);
  const eligible=(history:Array<{plan:string;start:string;end:string}>,active:{plan:string;start:string;end:string}|null)=>Boolean(active)&&!history.some(period=>period.plan===active!.plan&&period.start===active!.start&&period.end===active!.end);
  assert.equal(eligible([], {plan:"basic",start:"2026-01-01",end:"2027-01-01"}),true,"active interval without history is inferred");
  assert.equal(eligible([{plan:"basic",start:"2024-01-01",end:"2025-01-01"}], {plan:"basic",start:"2026-01-01",end:"2027-01-01"}),true,"older event history does not suppress the active inferred period");
  assert.equal(eligible([{plan:"basic",start:"2026-01-01",end:"2027-01-01"}], {plan:"basic",start:"2026-01-01",end:"2027-01-01"}),false,"matching period is not duplicated");
  assert.equal(eligible([{plan:"basic",start:"2024-01-01",end:"2025-01-01"}], null),false,"history without an active lifecycle interval adds nothing");
});

test("0044 preserves source timestamps separately and constrains version and event relationships",()=>{
  assert.match(migration,/source_recorded_at timestamptz/u);
  assert.match(migration,/legacy_cash_terms_partial' AND billing_period IS NULL/u);
  assert.match(migration,/legacy_cash_terms_partial',cash\.paid_at/u);
  assert.match(migration,/FOREIGN KEY\(current_price_version_id,id,plan_key\)[\s\S]*REFERENCES public\.customer_plan_price_versions\(id,source_price_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(payment_request_id,customer_id,price_version_id,plan_key\)[\s\S]*REFERENCES public\.customer_payment_requests\(id,customer_id,price_version_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(cash_payment_id,customer_id,plan_key\)[\s\S]*REFERENCES public\.admin_cash_payments\(id,customer_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(price_version_id,cash_payment_id,plan_key\)[\s\S]*REFERENCES public\.customer_plan_price_versions\(id,source_cash_payment_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(event_id,customer_id,plan_key\)[\s\S]*REFERENCES public\.customer_subscription_events\(id,customer_id,plan_key\)/u);
  assert.match(migration,/FOREIGN KEY\(period_id,customer_id,plan_key\)[\s\S]*REFERENCES public\.customer_subscription_periods\(id,customer_id,plan_key\)/u);
  assert.match(migration,/CHECK\(NOT purchasable OR \(amount>0/u);
});
