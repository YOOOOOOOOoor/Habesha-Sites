import assert from "node:assert/strict";
import { test } from "node:test";
import { isNotificationEmailDeliveryEnabled } from "./notificationEmailDeliveryWorker.js";

test("notification email delivery is disabled in QA even when SMTP settings exist", () => {
  assert.equal(isNotificationEmailDeliveryEnabled("qa", true), false);
  assert.equal(isNotificationEmailDeliveryEnabled("qa", false), false);
  assert.equal(isNotificationEmailDeliveryEnabled("standard", true), true);
  assert.equal(isNotificationEmailDeliveryEnabled("standard", false), false);
});
