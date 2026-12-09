import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("configuration scheduling lifecycle is separate from immutable plan versions",async()=>{
  const sql=await readFile(new URL("../migrations/0055_plan_configuration_schedules.sql",import.meta.url),"utf8");
  assert.match(sql,/CREATE TABLE public\.customer_plan_configuration_schedules/u);
  assert.match(sql,/FOREIGN KEY \(configuration_version_id, plan_key\)/u);
  assert.match(sql,/WHERE status = 'pending'/u);
  assert.match(sql,/customer_plan_configuration_audit_activation_once_uq/u);
  assert.match(sql,/WHERE action_type = 'activated'/u);
  assert.match(sql,/INSERT INTO public\.customer_plan_configuration_schedules[\s\S]*FROM public\.customer_plan_configuration_versions[\s\S]*WHERE lifecycle_status IN \('scheduled','cancelled'\)/u);
  assert.match(sql,/REVOKE UPDATE \(lifecycle_status, activated_at, cancelled_at, cancelled_by_user_id, cancellation_reason\)/u);
  assert.match(sql,/GRANT UPDATE \(status, activated_at, cancelled_at, cancelled_by_user_id, cancellation_reason\)/u);
  assert.doesNotMatch(sql,/UPDATE public\.customer_plan_configuration_versions|DROP TRIGGER|CREATE OR REPLACE FUNCTION public\.reject_customer_plan_version_mutation/u);
});
