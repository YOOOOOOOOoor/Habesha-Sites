import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { test } from "node:test";
import { DatabaseError } from "pg";
import { attachRequestId, createErrorHandler, errorHandler } from "./errorHandler.js";
import { ApiError } from "../errors/apiError.js";
import { TransactionCommittedCleanupError } from "../database/transactionErrors.js";
import { TransactionRollbackError } from "../database/transactionErrors.js";

test("error middleware preserves the API envelope and logs only allowlisted diagnostics", async () => {
  const app = express();
  app.use(attachRequestId);
  app.get("/unique", (_request, _response, next) => {
    const error = new DatabaseError("private raw message", 0, "error");
    error.code = "23505";
    error.detail = "private conflicting data";
    error.constraint = "private_constraint";
    next(error);
  });
  app.get("/api-error", (_request, _response, next) => {
    next(new ApiError(422, "INVALID_INPUT", "Please check this value."));
  });
  app.get("/unknown", (_request, _response, next) => {
    next(Object.assign(new Error("private raw stack detail"), { code: "23505" }));
  });
  app.get("/site/source", (_request, _response, next) => {
    next(new ApiError(503, "PUBLIC_WEBSITE_SOURCE_UNAVAILABLE", "internal source detail"));
  });
  app.get("/committed-cleanup", (_request, _response, next) => {
    next(new TransactionCommittedCleanupError(new Error("private release failure")));
  });
  app.get("/rollback-failure", (_request, _response, next) => {
    const rollbackError = new DatabaseError("private rollback diagnostic", 0, "error");
    rollbackError.code = "08006";
    next(new TransactionRollbackError(new Error("private callback diagnostic"), rollbackError));
  });
  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const logs: string[] = [];
  const originalConsoleError = console.error;
  console.error = (...values: unknown[]) => { logs.push(values.join(" ")); };
  try {
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const conflict = await fetch(`${baseUrl}/unique`);
    const conflictBody = await conflict.json();
    assert.equal(conflict.status, 409);
    assert.deepEqual(Object.keys(conflictBody).sort(), ["code", "message", "requestId", "success"]);
    assert.equal(conflictBody.success, false);
    assert.equal(conflictBody.code, "RESOURCE_CONFLICT");
    assert.equal(conflictBody.requestId, conflict.headers.get("x-request-id"));
    assert.ok(!JSON.stringify(conflictBody).includes("private"));

    const applicationError = await fetch(`${baseUrl}/api-error`);
    assert.equal(applicationError.status, 422);
    assert.equal((await applicationError.json()).code, "INVALID_INPUT");

    const unknown = await fetch(`${baseUrl}/unknown`);
    const unknownBody = await unknown.json();
    assert.equal(unknown.status, 500);
    assert.equal(unknownBody.code, "INTERNAL_ERROR");
    assert.ok(!JSON.stringify(unknownBody).includes("private raw stack detail"));

    const publicSource = await fetch(`${baseUrl}/site/source`);
    assert.equal(publicSource.status, 503);
    assert.match(await publicSource.text(), /Website temporarily unavailable/);

    const committedCleanup = await fetch(`${baseUrl}/committed-cleanup`);
    const committedCleanupBody = await committedCleanup.json();
    assert.equal(committedCleanup.status, 500);
    assert.equal(committedCleanupBody.code, "TRANSACTION_COMMITTED_CLEANUP_FAILED");
    assert.match(committedCleanupBody.message, /Do not retry automatically/);
    assert.ok(!JSON.stringify(committedCleanupBody).includes("private"));

    const rollbackFailure = await fetch(`${baseUrl}/rollback-failure`);
    const rollbackBody = await rollbackFailure.json();
    assert.equal(rollbackFailure.status, 500);
    assert.equal(rollbackBody.code, "INTERNAL_ERROR");
    assert.ok(!JSON.stringify(rollbackBody).includes("private"));

    assert.equal(logs.length, 6);
    const conflictLog = JSON.parse(logs[0]) as Record<string, unknown>;
    assert.equal(conflictLog.status, 409);
    assert.equal(conflictLog.code, "RESOURCE_CONFLICT");
    assert.equal(conflictLog.sqlState, "23505");
    assert.equal(conflictLog.category, "postgres");
    assert.ok(!logs.join("\n").includes("private"));
    const rollbackLog = JSON.parse(logs[5]) as Record<string, unknown>;
    assert.equal(rollbackLog.sqlState, "08006");
    assert.equal(rollbackLog.category, "postgres");
  } finally {
    console.error = originalConsoleError;
    server.close();
    await once(server, "close");
  }
});

test("a throwing diagnostic logger does not prevent the safe API response", async () => {
  const app = express();
  app.use(attachRequestId);
  app.get("/logger-failure", (_request, _response, next) => {
    next(new Error("private handler failure"));
  });
  app.use(createErrorHandler(() => { throw new Error("private logger failure"); }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/logger-failure`);
    const body = await response.json();
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.code, "INTERNAL_ERROR");
    assert.equal(body.requestId, response.headers.get("x-request-id"));
    assert.ok(!JSON.stringify(body).includes("private"));
  } finally {
    server.close();
    await once(server, "close");
  }
});
