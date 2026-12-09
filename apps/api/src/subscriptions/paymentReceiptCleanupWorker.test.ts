import assert from "node:assert/strict";
import test from "node:test";
import { isPaymentReceiptCleanupEnabled, startPaymentReceiptCleanupWorker } from "./paymentReceiptCleanupWorker.js";

test("receipt cleanup cannot run in QA, regardless of database configuration", () => {
  assert.equal(isPaymentReceiptCleanupEnabled("qa", true), false);
  assert.equal(isPaymentReceiptCleanupEnabled("standard", true), true);
  assert.equal(isPaymentReceiptCleanupEnabled("standard", false), false);
});

test("receipt cleanup worker logs failures, retries on the next tick, and shuts down cleanly", async () => {
  const errors: Record<string, unknown>[] = [];
  const completed: Record<string, unknown>[] = [];
  const batches: number[] = [];
  let timerCallback: (() => void) | undefined;
  let attempt = 0;
  const timer = { unref() {} } as unknown as ReturnType<typeof setInterval>;
  const stop = startPaymentReceiptCleanupWorker({
    intervalMs: 60_000,
    batchSize: 17,
    processBatch: async (size) => { batches.push(size); attempt += 1; if (attempt === 1) throw new Error("password=private-password user=private-user"); return 1; },
    logger: { info(record) { completed.push(record); }, error(record) { errors.push(record); } },
    timers: { setInterval(callback) { timerCallback = callback; return timer; }, clearInterval() {} },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  timerCallback?.();
  await new Promise<void>((resolve) => setImmediate(resolve));
  await stop();
  assert.equal(typeof timerCallback, "function");
  assert.deepEqual(batches, [17, 17]);
  assert.equal(errors[0]?.event, "payment_receipt_cleanup.batch_failed");
  assert.equal(errors[0]?.errorCategory, "UNCLASSIFIED");
  assert.equal(JSON.stringify(errors[0]).includes("private-password"), false);
  assert.equal(JSON.stringify(errors[0]).includes("private-user"), false);
  assert.equal(completed[0]?.event, "payment_receipt_cleanup.batch_completed");
});
