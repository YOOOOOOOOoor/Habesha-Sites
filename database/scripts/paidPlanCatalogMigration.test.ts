import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const url = new URL("../migrations/0026_paid_plan_catalog.sql", import.meta.url);
test("paid plan catalog preserves historical keys and gives new customers an unpaid private default", async () => {
  const sql = await readFile(url, "utf8");
  assert.match(sql, /UPDATE public\.customer_plans SET display_name='Essential'.*plan_key='free'/u);
  assert.match(sql, /SELECT 'legacy_free','Unpaid draft'/u);
  assert.match(sql, /VALUES\(NEW\.id,'legacy_free'\)/u);
  assert.match(sql, /INSERT INTO public\.customer_plan_entitlements\(plan_key,feature_key,value\)[\s\S]*SELECT 'legacy_free',feature_key,value FROM public\.customer_plan_entitlements WHERE plan_key='free'/u);
  assert.match(sql, /'free',100::numeric\),\('basic',300::numeric\),\('premium',500::numeric\)/u);
  assert.match(sql, /'ETB','configure_period',p\.amount,false/u);
  assert.match(sql, /customer_plan_visibility_audit_events/u);
  assert.match(sql, /ON CONFLICT\(plan_key\) DO NOTHING/u);
  assert.match(sql, /WHERE requested_plan_key='free' AND status IN \('pending','awaiting_payment'\)/u);
  assert.doesNotMatch(sql, /DELETE FROM public\.(customer_plan|users|customer_payment)/u);
});
