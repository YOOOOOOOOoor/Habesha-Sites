import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseQueryExecutor } from "../database/pool.js";
import { createCustomerNotificationOnce } from "./createCustomerNotification.js";

test("notification identity is the domain event, never its message text", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const keys = new Set<string>();
  const tx: DatabaseQueryExecutor = { async query(sql, values) {
    calls.push({ sql, values });
    const key = `${String(values?.[0])}:${String(values?.[5])}:${String(values?.[6])}`;
    const inserted = !keys.has(key); keys.add(key);
    return { rows: [], rowCount: inserted ? 1 : 0 } as never;
  } };
  const event = { userId: "customer", type: "payment_submitted" as const, title: "Payment submitted", message: "same copy", targetPath: "/customer/subscription", sourceEventType: "payment.submitted", sourceEventId: "payment-id" };
  assert.equal(await createCustomerNotificationOnce(tx, event), true);
  assert.equal(await createCustomerNotificationOnce(tx, { ...event, message: "edited copy" }), false);
  assert.equal(await createCustomerNotificationOnce(tx, { ...event, sourceEventId: "another-payment-id" }), true);
  assert.equal(calls.length, 3);
  assert.match(calls[0]!.sql, /ON CONFLICT\(user_id,source_event_type,source_event_id\)[\s\S]*DO NOTHING/u);
  assert.equal(calls[0]!.values?.[5], "payment.submitted");
  assert.equal(calls[0]!.values?.[6], "payment-id");
});
