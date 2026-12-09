import assert from "node:assert/strict";
import { test } from "node:test";
import { startCustomerLifecycleWorker, type CustomerLifecycleWorkerLogger } from "./customerLifecycleWorker.js";

function fakeTimers() {
  let callback: (() => void) | undefined;
  let cleared = false;
  const handle = { unref() {} } as unknown as ReturnType<typeof setInterval>;
  return {
    timers: {
      setInterval: ((next: () => void) => { callback = next; return handle; }) as typeof setInterval,
      clearInterval: (() => { cleared = true; }) as typeof clearInterval,
    },
    tick() { callback?.(); },
    get cleared() { return cleared; },
  };
}

const flush = async () => { await new Promise<void>((resolve) => setImmediate(resolve)); };

test("lifecycle worker serializes batches and waits for in-flight processing during shutdown", async () => {
  const fake = fakeTimers();
  const records: Array<{ level: string; record: Record<string, unknown> }> = [];
  const logger: CustomerLifecycleWorkerLogger = { info: (record) => records.push({ level: "info", record }), error: (record) => records.push({ level: "error", record }) };
  let calls = 0;
  let finish!: (count: number) => void;
  const stop = startCustomerLifecycleWorker({ timers: fake.timers, logger, processBatch: async () => { calls += 1; return new Promise<number>((resolve) => { finish = resolve; }); } });
  await flush();
  fake.tick();
  assert.equal(calls, 1);
  let stopped = false;
  const stopping = stop().then(() => { stopped = true; });
  assert.equal(fake.cleared, true);
  assert.equal(stopped, false);
  finish(3);
  await stopping;
  fake.tick();
  assert.equal(calls, 1);
  assert.equal(records[0]?.record.processed, 3);
});

test("lifecycle worker logs errors and retries persisted deadlines on its next poll", async () => {
  const fake = fakeTimers();
  const records: Array<{ level: string; record: Record<string, unknown> }> = [];
  const logger: CustomerLifecycleWorkerLogger = { info: (record) => records.push({ level: "info", record }), error: (record) => records.push({ level: "error", record }) };
  let calls = 0;
  const stop = startCustomerLifecycleWorker({ timers: fake.timers, logger, processBatch: async () => { calls += 1; if (calls === 1) throw new Error("password=private-password user=private-user"); return 2; } });
  await flush();
  assert.equal(records[0]?.record.event, "customer_lifecycle.batch_failed");
  assert.equal(records[0]?.record.errorCategory, "UNCLASSIFIED");
  assert.equal(JSON.stringify(records[0]?.record).includes("private-password"), false);
  assert.equal(JSON.stringify(records[0]?.record).includes("private-user"), false);
  fake.tick();
  await flush();
  assert.equal(calls, 2);
  assert.equal(records[1]?.record.processed, 2);
  await stop();
});
