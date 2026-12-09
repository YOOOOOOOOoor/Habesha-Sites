import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("../migrations/0057_customer_account_audit_events.sql", import.meta.url), "utf8");

test("0057 creates immutable account audit history independent of websites", () => {
  assert.match(migration, /CREATE TABLE public\.customer_account_audit_events/u);
  assert.match(migration, /customer_id uuid NOT NULL REFERENCES public\.users\(id\).*ON DELETE RESTRICT/u);
  assert.match(migration, /actor_user_id uuid NOT NULL REFERENCES public\.users\(id\).*ON DELETE RESTRICT/u);
  assert.match(migration, /event_type IN \('suspended', 'restored'\)/u);
  assert.match(migration, /reason text NOT NULL CHECK \(char_length\(trim\(reason\)\) BETWEEN 1 AND 500\)/u);
  assert.match(migration, /metadata jsonb NOT NULL DEFAULT '\{\}'::jsonb CHECK \(jsonb_typeof\(metadata\) = 'object'\)/u);
  assert.match(migration, /customer_id, occurred_at DESC, id DESC/u);
  assert.match(migration, /BEFORE UPDATE OR DELETE/u);
  assert.match(migration, /GRANT INSERT \(customer_id, actor_user_id, event_type, reason, metadata\)/u);
  assert.doesNotMatch(migration, /website_id|UPDATE public\.websites|customer_subscription_periods/u);
});
