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
    error.constraint = "customer_payment_requests_rejection_consistency_check";
    error.table = "customer_payment_requests";
    error.column = "rejection_reason";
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
  app.use(express.json());
  app.post("/api/v1/admin/payments/requests/:paymentId/review", (_request, _response, next) => {
    const error = new DatabaseError("private not-null detail", 0, "error");
    error.code = "23502";
    error.table = "customer_notifications";
    error.column = "user_id";
    error.constraint = "customer_notifications_user_id_fkey";
    next(error);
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

    const notNullFailure = await fetch(`${baseUrl}/api/v1/admin/payments/requests/payment-id/review`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision: "reject" }) });
    const notNullBody = await notNullFailure.json();
    assert.equal(notNullFailure.status, 500);
    assert.equal(notNullBody.code, "INTERNAL_ERROR");
    assert.ok(!JSON.stringify(notNullBody).includes("customer_notifications"));

    assert.equal(logs.length, 7);
    const conflictLog = JSON.parse(logs[0]) as Record<string, unknown>;
    assert.equal(conflictLog.status, 409);
    assert.equal(conflictLog.code, "RESOURCE_CONFLICT");
    assert.equal(conflictLog.sqlState, "23505");
    assert.equal(conflictLog.constraint, "customer_payment_requests_rejection_consistency_check");
    assert.equal(conflictLog.table, "customer_payment_requests");
    assert.equal(conflictLog.column, "rejection_reason");
    assert.equal(conflictLog.category, "postgres");
    assert.ok(!logs.join("\n").includes("private"));
    const rollbackLog = JSON.parse(logs[5]) as Record<string, unknown>;
    assert.equal(rollbackLog.sqlState, "08006");
    assert.equal(rollbackLog.category, "postgres");
    const paymentLog = JSON.parse(logs[6]) as Record<string, unknown>;
    assert.equal(paymentLog.operation, "admin_payment_review_reject");
    assert.equal(paymentLog.sqlState, "23502");
    assert.equal(paymentLog.table, "customer_notifications");
    assert.equal(paymentLog.column, "user_id");
    assert.equal(paymentLog.constraint, "customer_notifications_user_id_fkey");
    assert.ok(!logs.join("\n").includes("private"));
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

test("development diagnostics capture homepage demo exceptions with sanitized messages and stacks only in logs", async () => {
  const app = express();
  const logs: string[] = [];
  app.use(attachRequestId);
  app.get("/api/v1/public/homepage/demo-template", (_request, _response, next) => {
    const cause = new Error("ZodError: invalid palette; password=hunter2; DATABASE_URL=postgres://admin:db-secret@localhost/habesha");
    next(new ApiError(500, "GENERATED_TEMPLATE_CONFIGURATION_INVALID", "The selected homepage demonstration is temporarily unavailable.", { cause }));
  });
  app.use(createErrorHandler((entry) => logs.push(entry), { developmentDiagnostics: true }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address === "object");
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/public/homepage/demo-template`);
    const body = await response.json();
    assert.equal(response.status, 500);
    assert.equal(body.code, "GENERATED_TEMPLATE_CONFIGURATION_INVALID");
    assert.equal(body.message, "The selected homepage demonstration is temporarily unavailable.");
    assert.doesNotMatch(JSON.stringify(body), /hunter2|db-secret|postgres:|ZodError/u);
    assert.equal(logs.length, 1);
    const diagnostic = JSON.parse(logs[0]!) as { developmentError?: { cause?: { message?: string; stack?: string }; stack?: string }; route?: string };
    assert.equal(diagnostic.route, "/api/v1/public/homepage/demo-template");
    assert.match(diagnostic.developmentError?.cause?.message ?? "", /ZodError: invalid palette/u);
    assert.match(diagnostic.developmentError?.cause?.stack ?? "", /errorHandler\.test\.ts/u);
    assert.match(diagnostic.developmentError?.stack ?? "", /errorHandler\.test\.ts/u);
    assert.doesNotMatch(logs[0]!, /hunter2|db-secret|postgres:\/\/admin/u);
  } finally {
    server.close(); await once(server, "close");
  }
});

test("the app's own 413 errors keep their code and message; only body-parser limits read as too large", async () => {
  const app = express();
  app.use(attachRequestId);
  app.post("/limit", (_request, _response, next) => next(new ApiError(413, "FREE_IMAGE_LIMIT_REACHED", "The free plan includes up to 20 images.")));
  app.post("/parser", express.raw({ type: () => true, limit: 10 }), (_request, response) => { response.json({}); });
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    const limit = await fetch(`http://127.0.0.1:${address.port}/limit`, { method: "POST" });
    assert.equal(limit.status, 413);
    const limitBody = await limit.json() as { code: string; message: string };
    assert.equal(limitBody.code, "FREE_IMAGE_LIMIT_REACHED");
    assert.equal(limitBody.message, "The free plan includes up to 20 images.");
    const parser = await fetch(`http://127.0.0.1:${address.port}/parser`, { method: "POST", body: "more than ten bytes" });
    assert.equal(parser.status, 413);
    assert.equal(((await parser.json()) as { code: string }).code, "REQUEST_TOO_LARGE");
  } finally {
    server.close();
    await once(server, "close");
  }
});
