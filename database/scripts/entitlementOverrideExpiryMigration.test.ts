import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("expiry audit migration adds system events and one-event-per-override protection without rewriting history", async () => {
  const sql = await readFile(new URL("../migrations/0053_entitlement_override_expiry_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER COLUMN actor_user_id DROP NOT NULL/u);
  assert.match(sql, /'override\.expired'/u);
  assert.match(sql, /customer_plan_entitlement_audit_expiry_actor_check/u);
  assert.match(sql, /customer_plan_entitlement_audit_expiry_override_check/u);
  assert.match(sql, /CREATE UNIQUE INDEX customer_plan_entitlement_audit_expiry_once_idx/u);
  assert.match(sql, /ON public\.customer_plan_entitlement_audit_events \(override_id\)/u);
  assert.match(sql, /WHERE action_type = 'override\.expired'/u);
  assert.doesNotMatch(sql, /UPDATE public\.|DELETE FROM|TRUNCATE|DROP TABLE|DROP TRIGGER/u);
});
