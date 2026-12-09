import assert from "node:assert/strict";
import test from "node:test";
import { hasPendingScheduledDowngrade } from "./subscriptionControlState.js";

test("a downgrade is pending only while its key exists and its applied timestamp is null", () => {
  assert.equal(hasPendingScheduledDowngrade("free", null), true);
  assert.equal(hasPendingScheduledDowngrade("free", undefined), true);
  assert.equal(hasPendingScheduledDowngrade("free", new Date("2026-11-26T00:00:00Z")), false);
  assert.equal(hasPendingScheduledDowngrade(null, null), false);
  assert.equal(hasPendingScheduledDowngrade(undefined, null), false);
});
