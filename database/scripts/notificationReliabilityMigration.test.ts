import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("notification reliability migration adds event uniqueness and retained SMTP outcomes without replacing history",async()=>{
  const sql=await readFile(new URL("../migrations/0062_notification_delivery_reliability.sql",import.meta.url),"utf8");
  assert.match(sql,/source_event_type text[\s\S]*source_event_id uuid/u);
  assert.match(sql,/CREATE UNIQUE INDEX customer_notifications_source_event_unique_idx[\s\S]*ON public\.customer_notifications\(user_id,source_event_type,source_event_id\)/u);
  assert.match(sql,/status IN \('pending','processing','accepted','failed','permanently_failed','suppressed','uncertain'\)/u);
  assert.match(sql,/CREATE TABLE public\.customer_notification_email_delivery_attempts/u);
  assert.match(sql,/status IN \('claimed','sending','accepted','retryable_failure','permanent_failure','uncertain','abandoned'\)/u);
  assert.match(sql,/customer_notification_email_attempt_active_unique_idx/u);
  assert.doesNotMatch(sql,/DELETE FROM public\.(customer_notifications|customer_notification_email_deliveries)|DROP TABLE/u);
});
