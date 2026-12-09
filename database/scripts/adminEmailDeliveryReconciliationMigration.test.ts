import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migration = await readFile(new URL("../migrations/0063_admin_email_delivery_reconciliation.sql", import.meta.url), "utf8");

test("0063 preserves the original delivery and links constrained resend operations", () => {
  assert.match(migration, /DROP CONSTRAINT customer_notification_email_deliveries_notification_id_key/u);
  assert.match(migration, /resend_of_delivery_id uuid/u);
  assert.match(migration, /FOREIGN KEY \(resend_of_delivery_id, notification_id\)[\s\S]*REFERENCES public\.customer_notification_email_deliveries\(id, notification_id\)/u);
  assert.match(migration, /customer_notification_email_original_delivery_unique_idx/u);
  assert.match(migration, /customer_notification_email_active_resend_unique_idx/u);
});

test("0063 appends attributed reconciliation history with evidence and duplicate-risk constraints", () => {
  assert.match(migration, /CREATE TABLE public\.customer_notification_email_reconciliation_actions/u);
  assert.match(migration, /admin_user_id uuid NOT NULL REFERENCES public\.users/u);
  assert.match(migration, /evidence_reference text/u);
  assert.match(migration, /duplicate_risk_acknowledged boolean/u);
  assert.match(migration, /customer_notification_email_reconciliation_immutable/u);
  assert.match(migration, /GRANT INSERT \(delivery_id, resend_delivery_id, admin_user_id/u);
  assert.doesNotMatch(migration, /UPDATE public\.customer_notification_email_delivery_attempts|DELETE FROM public\.customer_notification_email_delivery_attempts|DROP TABLE/u);
});
