import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("customer entitlement override migration adds customer scope without rewriting existing overrides or audit", async () => {
  const sql=await readFile(new URL("../migrations/0052_customer_entitlement_overrides.sql",import.meta.url),"utf8");
  const base=await readFile(new URL("../migrations/0015_plan_entitlement_engine.sql",import.meta.url),"utf8");
  assert.match(sql,/ALTER COLUMN plan_key DROP NOT NULL/u);
  assert.match(sql,/ADD COLUMN customer_user_id uuid/u);
  assert.match(sql,/customer_plan_entitlement_overrides_customer_fk/u);
  assert.match(sql,/customer_plan_entitlement_overrides_target_check/u);
  assert.match(sql,/plan_key IS NOT NULL AND customer_user_id IS NULL/u);
  assert.match(sql,/plan_key IS NULL AND customer_user_id IS NOT NULL/u);
  assert.match(sql,/customer_plan_entitlement_overrides_customer_resolution_idx/u);
  assert.match(sql,/customer_plan_entitlement_audit_customer_history_idx/u);
  assert.match(base,/customer_plan_entitlement_audit_immutable/u);
  assert.match(sql,/GRANT SELECT \(customer_user_id\), INSERT \(customer_user_id\)/u);
  assert.doesNotMatch(sql,/UPDATE public\.|DELETE FROM|TRUNCATE|DROP TABLE|DROP TRIGGER/u);
});
