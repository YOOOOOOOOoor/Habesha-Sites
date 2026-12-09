import assert from "node:assert/strict";
import { test } from "node:test";
import { startPlanConfigurationWorker } from "./planConfigurationWorker.js";

test("plan configuration worker logs only a safe category for database errors", async () => {
  const records: string[] = [];
  let timerCallback: (() => void) | undefined;
  const timer = { unref() {} } as unknown as ReturnType<typeof setInterval>;
  const stop = startPlanConfigurationWorker({
    processBatch: async () => { throw Object.assign(new Error("postgres://private-user:private-password@private-host/db"), { code: "08006" }); },
    timers: {
      setInterval(callback) { timerCallback = callback; return timer; },
      clearInterval() {},
    },
  });
  const originalError = console.error;
  console.error = (message?: unknown) => { records.push(String(message)); };
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    timerCallback?.();
    await new Promise<void>((resolve) => setImmediate(resolve));
  } finally {
    console.error = originalError;
    await stop();
  }
  assert.equal(records.length, 1);
  assert.match(records[0] ?? "", /POSTGRES_08006/u);
  assert.equal(records.join(" ").includes("private-user"), false);
  assert.equal(records.join(" ").includes("private-password"), false);
  assert.equal(records.join(" ").includes("private-host"), false);
  assert.equal(records.join(" ").includes("postgres://"), false);
});
