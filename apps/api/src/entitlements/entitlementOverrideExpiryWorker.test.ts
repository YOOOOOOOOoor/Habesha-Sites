import assert from "node:assert/strict";
import { test } from "node:test";
import { startEntitlementOverrideExpiryWorker, type ExpiryWorkerLogger } from "./entitlementOverrideExpiryWorker.js";

function fakeTimers() {
  let callback: (() => void) | undefined;
  let cleared = false;
  const handle = { unref() {} } as unknown as ReturnType<typeof setInterval>;
  return {
    timers: {
      setInterval: ((next: () => void, _delay: number) => { callback = next; return handle; }) as typeof setInterval,
      clearInterval: ((_timer: ReturnType<typeof setInterval>) => { cleared = true; }) as typeof clearInterval,
    },
    tick() { callback?.(); },
    get cleared() { return cleared; },
  };
}

const flush = async () => { await new Promise<void>((resolve) => setImmediate(resolve)); };

test("worker prevents overlapping batches and waits for in-flight work on shutdown", async () => {
  const fake = fakeTimers();
  const records: Array<{ level: string; record: Record<string, unknown> }> = [];
  const logger: ExpiryWorkerLogger = { info: (record) => records.push({ level: "info", record }), error: (record) => records.push({ level: "error", record }) };
  let calls = 0;
  let finish!: (count: number) => void;
  const stop = startEntitlementOverrideExpiryWorker({
    intervalMs: 10_000,
    batchSize: 7,
    timers: fake.timers,
    logger,
    processBatch: async () => { calls += 1; return new Promise<number>((resolve) => { finish = resolve; }); },
  });
  await flush();
  fake.tick();
  assert.equal(calls, 1);
  let stopped = false;
  const stopping = stop().then(() => { stopped = true; });
  assert.equal(fake.cleared, true);
  assert.equal(stopped, false);
  finish(4);
  await stopping;
  fake.tick();
  assert.equal(calls, 1);
  assert.equal(records[0]?.record.processed, 4);
});

test("worker logs a failed batch and retries at the next interval", async () => {
  const fake = fakeTimers();
  const records: Array<{ level: string; record: Record<string, unknown> }> = [];
  const logger: ExpiryWorkerLogger = { info: (record) => records.push({ level: "info", record }), error: (record) => records.push({ level: "error", record }) };
  let calls = 0;
  const stop = startEntitlementOverrideExpiryWorker({
    intervalMs: 10_000,
    batchSize: 5,
    timers: fake.timers,
    logger,
    processBatch: async () => { calls += 1; if (calls === 1) throw new Error("temporary failure"); return 2; },
  });
  await flush();
  assert.equal(calls, 1);
  assert.equal(records[0]?.record.event, "entitlement_override_expiry.batch_failed");
  fake.tick();
  await flush();
  assert.equal(calls, 2);
  assert.equal(records[1]?.record.processed, 2);
  await stop();
});

test("worker logs only a safe category for database errors", async () => {
  const fake = fakeTimers();
  const records: Array<{ level: string; record: Record<string, unknown> }> = [];
  const logger: ExpiryWorkerLogger = { info: (record) => records.push({ level: "info", record }), error: (record) => records.push({ level: "error", record }) };
  const stop = startEntitlementOverrideExpiryWorker({
    timers: fake.timers,
    logger,
    processBatch: async () => { throw Object.assign(new Error("postgres://private-user:private-password@private-host/db"), { code: "08006" }); },
  });
  await flush();
  const logged = JSON.stringify(records[0]?.record);
  assert.equal(records[0]?.record.errorCategory, "POSTGRES_08006");
  assert.equal(logged.includes("private-user"), false);
  assert.equal(logged.includes("private-password"), false);
  assert.equal(logged.includes("private-host"), false);
  assert.equal(logged.includes("postgres://"), false);
  await stop();
});
