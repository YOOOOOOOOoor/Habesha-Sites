import assert from "node:assert/strict";
import { test } from "node:test";
import { safeWorkerErrorCategory } from "./safeWorkerErrorCategory.js";

test("worker error categories retain safe SQLSTATE and network diagnostics only", () => {
  assert.equal(safeWorkerErrorCategory(Object.assign(new Error("private role details"), { code: "08006" })), "POSTGRES_08006");
  assert.equal(safeWorkerErrorCategory(Object.assign(new Error("connection to private host"), { code: "ECONNREFUSED" })), "NETWORK_ECONNREFUSED");
  assert.equal(safeWorkerErrorCategory(new Error("password=private-password user=private-user")), "UNCLASSIFIED");
});
