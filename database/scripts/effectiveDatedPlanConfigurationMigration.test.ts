import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("effective dated plan configuration migration adds scheduled lifecycle, single-time conflict protection, and append-only audit",async()=>{
  const sql=await readFile(new URL("../migrations/0054_effective_dated_plan_configurations.sql",import.meta.url),"utf8");
  assert.match(sql,/lifecycle_status IN \('active','scheduled','cancelled'\)/u);
  assert.match(sql,/customer_plan_configuration_versions_scheduled_time_uq/u);
  assert.match(sql,/WHERE lifecycle_status = 'scheduled'/u);
  assert.match(sql,/customer_plan_configuration_audit_events/u);
  assert.match(sql,/BEFORE UPDATE OR DELETE/u);
  assert.match(sql,/GRANT UPDATE \(lifecycle_status, activated_at, cancelled_at, cancelled_by_user_id, cancellation_reason\)/u);
  assert.match(sql,/GRANT INSERT \(id, plan_key, version_number, display_name, website_limit, feature_snapshot, provenance, lifecycle_status, effective_at, created_by_user_id, reason\)/u);
  assert.doesNotMatch(sql,/UPDATE public\.customer_plans|DELETE FROM|TRUNCATE|DROP TABLE/u);
});
