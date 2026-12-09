import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("subscription expiry reminder migration adds expiry-scoped uniqueness and customer notification types",async()=>{
  const sql=await readFile(new URL("../migrations/0064_subscription_expiry_reminders.sql",import.meta.url),"utf8");
  assert.match(sql,/CREATE TABLE public\.customer_subscription_expiry_reminders/u);
  assert.match(sql,/customer_id uuid NOT NULL REFERENCES public\.customer_lifecycles\(customer_id\)/u);
  assert.match(sql,/subscription_expires_at timestamptz NOT NULL/u);
  assert.match(sql,/reminder_days IN \(1,7\)/u);
  assert.match(sql,/UNIQUE\(customer_id,subscription_expires_at,reminder_days\)/u);
  assert.match(sql,/BEFORE UPDATE OR DELETE ON public\.customer_subscription_expiry_reminders/u);
  assert.match(sql,/subscription_expiring_7_days/u);
  assert.match(sql,/subscription_expiring_1_day/u);
  assert.doesNotMatch(sql,/DELETE FROM public\.(customer_notifications|customer_notification_email_deliveries)|DROP TABLE/u);
});
