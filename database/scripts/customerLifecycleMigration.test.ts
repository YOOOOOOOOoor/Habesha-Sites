import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const sqlUrl=new URL("../migrations/0024_customer_lifecycle_trials.sql",import.meta.url);
const configurableSqlUrl=new URL("../migrations/0049_configurable_customer_trials.sql",import.meta.url);
const deadlineIndexesSqlUrl=new URL("../migrations/0060_customer_lifecycle_deadline_indexes.sql",import.meta.url);
const billingNoticeSqlUrl=new URL("../migrations/0061_subscription_billing_period_notification.sql",import.meta.url);
test("customer lifecycle migration separates acquisition, subscription, and trial state while preserving existing customers",async()=>{
  const sql=await readFile(sqlUrl,"utf8");
  assert.match(sql,/CREATE TABLE public\.customer_lifecycles/u);
  assert.match(sql,/ALTER TABLE public\.websites ADD COLUMN lifecycle_suspended boolean NOT NULL DEFAULT false/u);
  assert.match(sql,/acquisition_type text NOT NULL[\s\S]*'self_service'[\s\S]*'admin_created'/u);
  assert.match(sql,/subscription_state text NOT NULL[\s\S]*'awaiting_payment'[\s\S]*'active'[\s\S]*'expired'[\s\S]*'cancelled'/u);
  assert.match(sql,/trial_expires_at=trial_started_at \+ interval '24 hours'/u);
  assert.match(sql,/SELECT id,'self_service','active' FROM public\.users WHERE platform_role='client'/u);
  assert.match(sql,/users_initialize_customer_lifecycle/u);
  assert.match(sql,/CREATE TABLE public\.customer_trial_audit_events/u);
  assert.match(sql,/customer_trial_audit_immutable/u);
  assert.match(sql,/CREATE TABLE public\.admin_cash_payments/u);
  assert.match(sql,/FOREIGN KEY\(plan_change_request_id,customer_id,plan_key\)[\s\S]*REFERENCES public\.customer_plan_change_requests\(id,customer_id,requested_plan_key\)/u);
  assert.match(sql,/FOREIGN KEY\(price_id,plan_key\)[\s\S]*REFERENCES public\.customer_plan_prices\(id,plan_key\)/u);
  assert.match(sql,/CREATE TABLE public\.admin_cash_payment_audit_events/u);
  assert.match(sql,/admin_cash_payment_immutable/u);
  assert.doesNotMatch(sql,/DROP TABLE|DELETE FROM public\.(users|websites|customer_plan_assignments)/u);
});

test("configurable trial migration extends the account lifecycle and immutable audit history",async()=>{
  const sql=await readFile(configurableSqlUrl,"utf8");
  assert.match(sql,/trial_duration_seconds integer/u);
  assert.match(sql,/trial_plan_key text/u);
  assert.match(sql,/trial_configuration_version_id uuid/u);
  assert.match(sql,/trial_ended_at timestamptz/u);
  assert.match(sql,/customer_plan_configuration_versions\(id,plan_key\)/u);
  assert.match(sql,/customer_trial_audit_events DROP CONSTRAINT customer_trial_audit_events_action_check/u);
  assert.match(sql,/CHECK\(action IN \('granted','regranted','expired','converted'\)\)/u);
  assert.match(sql,/UPDATE public\.customer_lifecycles[\s\S]*trial_duration_seconds=86400/u);
  assert.doesNotMatch(sql,/UPDATE public\.customer_trial_audit_events/u,"immutable historical trial audit events are not rewritten");
  assert.doesNotMatch(sql,/DROP TABLE|DELETE FROM|UPDATE public\.(users|customer_plan_assignments|admin_cash_payments)/u);
});

test("scheduled lifecycle deadline indexes preserve all persisted lifecycle history",async()=>{
  const sql=await readFile(deadlineIndexesSqlUrl,"utf8");
  assert.match(sql,/customer_lifecycles_active_expiry_due_idx[\s\S]*WHERE subscription_state='active'/u);
  assert.match(sql,/customer_lifecycles_grace_expiry_due_idx[\s\S]*WHERE subscription_state='grace'/u);
  assert.match(sql,/customer_lifecycles_trial_expiry_due_idx[\s\S]*WHERE trial_state='active'/u);
  assert.doesNotMatch(sql,/DROP TABLE|DELETE FROM|UPDATE public\.customer_lifecycles/u);
});

test("billing-period notification migration extends the type constraint without rewriting notice history",async()=>{
  const sql=await readFile(billingNoticeSqlUrl,"utf8");
  assert.match(sql,/DROP CONSTRAINT customer_notifications_notification_type_check/u);
  assert.match(sql,/subscription_billing_period_changed/u);
  assert.doesNotMatch(sql,/DELETE FROM|UPDATE public\.customer_notifications/u);
});
