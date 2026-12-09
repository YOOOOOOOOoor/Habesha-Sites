import assert from "node:assert/strict";
import test from "node:test";
import { LatestRequest } from "./latestRequest.js";

test("starting a route load aborts and invalidates its predecessor", async () => {
  const requests = new LatestRequest();
  const oldRequest = requests.begin();
  const newRequest = requests.begin();
  assert.equal(oldRequest.signal.aborted, true);
  assert.equal(requests.isCurrent(oldRequest), false);
  assert.equal(requests.isCurrent(newRequest), true);

  let displayed = "";
  const oldResponse = Promise.resolve("older website").then((value) => { if (requests.isCurrent(oldRequest)) displayed = value; });
  const newResponse = Promise.resolve("current website").then((value) => { if (requests.isCurrent(newRequest)) displayed = value; });
  await Promise.all([oldResponse, newResponse]);
  assert.equal(displayed, "current website");
});

test("cleanup invalidates the active route request", () => {
  const requests = new LatestRequest();
  const active = requests.begin();
  requests.cancel(active);
  assert.equal(active.signal.aborted, true);
  assert.equal(requests.isCurrent(active), false);
});
