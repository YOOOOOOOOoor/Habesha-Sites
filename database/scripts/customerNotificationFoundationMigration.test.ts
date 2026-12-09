import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const billingNotifications = await readFile(new URL("../migrations/0058_billing_customer_notifications.sql", import.meta.url), "utf8");
const emailDelivery = await readFile(new URL("../migrations/0059_customer_notification_email_delivery.sql", import.meta.url), "utf8");

test("0058 extends the existing customer notification types without rewriting history", () => {
  assert.match(billingNotifications, /ALTER TABLE public\.customer_notifications/u);
  assert.match(billingNotifications, /DROP CONSTRAINT customer_notifications_notification_type_check/u);
  assert.match(billingNotifications, /payment_submitted/u);
  assert.match(billingNotifications, /subscription_downgrade_scheduled/u);
  assert.doesNotMatch(billingNotifications, /DROP TABLE|DELETE FROM|UPDATE public\.customer_notifications/u);
});

test("0059 enables email delivery without treating existing addresses as verified", () => {
  assert.match(emailDelivery, /ADD COLUMN email_verified_at timestamptz/u);
  assert.doesNotMatch(emailDelivery, /UPDATE public\.users SET email_verified_at/u);
  assert.match(emailDelivery, /notification_id uuid NOT NULL UNIQUE REFERENCES public\.customer_notifications/u);
  assert.match(emailDelivery, /status IN \('pending','processing','accepted','failed','permanently_failed','suppressed'\)/u);
  assert.match(emailDelivery, /customer_notification_email_delivery_due_idx/u);
  assert.match(emailDelivery, /customer_notification_email_delivery_lease_idx/u);
  assert.doesNotMatch(emailDelivery, /DROP TABLE|DELETE FROM/u);
});
