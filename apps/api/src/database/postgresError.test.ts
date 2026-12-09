import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseError } from "pg";
import { ApiError } from "../errors/apiError.js";
import { getDatabaseErrorDiagnostics, mapPostgresError } from "./postgresError.js";
import { TransactionRollbackError } from "./transactionErrors.js";

function postgresError(code: string): DatabaseError {
  const error = new DatabaseError("private database message", 0, "error");
  error.code = code;
  error.detail = "private conflicting value";
  error.hint = "private hint";
  error.constraint = "customer_payment_requests_rejection_consistency_check";
  error.table = "customer_payment_requests";
  error.column = "rejection_reason";
  return error;
}

test("23505 maps to a safe generic conflict", () => {
  const error = postgresError("23505");
  const mapped = mapPostgresError(error);
  assert.ok(mapped instanceof ApiError);
  assert.equal(mapped.statusCode, 409);
  assert.equal(mapped.code, "RESOURCE_CONFLICT");
  assert.match(mapped.message, /already exists/);
  assert.ok(!JSON.stringify(mapped).includes("private"));
});

test("foreign key, check, and not-null violations remain generic 500s", () => {
  for (const sqlState of ["23503", "23514", "23502"]) {
    const mapped = mapPostgresError(postgresError(sqlState));
    assert.ok(mapped instanceof ApiError);
    assert.equal(mapped.statusCode, 500);
    assert.equal(mapped.code, "INTERNAL_ERROR");
  }
});

test("22P02 is internal by default and client input only by explicit context", () => {
  const error = postgresError("22P02");
  const defaultMapping = mapPostgresError(error);
  assert.ok(defaultMapping instanceof ApiError);
  assert.equal(defaultMapping.statusCode, 500);
  const contextualMapping = mapPostgresError(error, { invalidTextRepresentationIsClientFault: true });
  assert.ok(contextualMapping instanceof ApiError);
  assert.equal(contextualMapping.statusCode, 400);
  assert.equal(contextualMapping.code, "INVALID_INPUT");
});

test("recognized SQLSTATE and native network failures map to safe 503", () => {
  const postgresUnavailable = mapPostgresError(postgresError("57P03"));
  assert.ok(postgresUnavailable instanceof ApiError);
  assert.equal(postgresUnavailable.statusCode, 503);
  assert.equal(postgresUnavailable.code, "DATABASE_UNAVAILABLE");

  const networkError = Object.assign(new Error("private socket diagnostic"), {
    code: "ECONNREFUSED",
    errno: -111,
    syscall: "connect",
  });
  const networkMapping = mapPostgresError(networkError);
  assert.ok(networkMapping instanceof ApiError);
  assert.equal(networkMapping.statusCode, 503);
  assert.equal(networkMapping.cause, networkError);
});

test("availability classification accepts only valid five-character SQLSTATEs", () => {
  for (const sqlState of ["08A01", "08006", "08000"]) {
    const mapped = mapPostgresError(postgresError(sqlState));
    assert.ok(mapped instanceof ApiError);
    assert.equal(mapped.statusCode, 503);
    assert.equal(mapped.code, "DATABASE_UNAVAILABLE");
  }

  for (const sqlState of ["08", "08abc", "08!00", "0800"]) {
    const error = postgresError(sqlState);
    const mapped = mapPostgresError(error);
    assert.ok(mapped instanceof ApiError);
    assert.equal(mapped.statusCode, 500);
    assert.equal(mapped.code, "INTERNAL_ERROR");
    assert.deepEqual(getDatabaseErrorDiagnostics(error), { category: "postgres", constraint: "customer_payment_requests_rejection_consistency_check", table: "customer_payment_requests", column: "rejection_reason" });
  }
});

test("rollback diagnostics expose only the verified rollback SQLSTATE", () => {
  const callbackError = new Error("private callback failure");
  const rollbackError = postgresError("08006");
  const wrapped = new TransactionRollbackError(callbackError, rollbackError);
  const diagnostics = getDatabaseErrorDiagnostics(wrapped);

  assert.deepEqual(diagnostics, { category: "postgres", sqlState: "08006", constraint: "customer_payment_requests_rejection_consistency_check", table: "customer_payment_requests", column: "rejection_reason" });
  assert.ok(!JSON.stringify(diagnostics).includes("private"));
  assert.equal(mapPostgresError(wrapped), undefined);
});

test("unknown SQLSTATE remains generic 500 and exposes only safe diagnostics", () => {
  const error = postgresError("42601");
  const mapped = mapPostgresError(error);
  assert.ok(mapped instanceof ApiError);
  assert.equal(mapped.statusCode, 500);
  assert.equal(mapped.code, "INTERNAL_ERROR");
  assert.deepEqual(getDatabaseErrorDiagnostics(error), { category: "postgres", sqlState: "42601", constraint: "customer_payment_requests_rejection_consistency_check", table: "customer_payment_requests", column: "rejection_reason" });
});

test("arbitrary JavaScript errors with code properties are not treated as PostgreSQL errors", () => {
  const arbitrary = Object.assign(new Error("private error"), { code: "23505" });
  assert.equal(mapPostgresError(arbitrary), undefined);
  assert.equal(getDatabaseErrorDiagnostics(arbitrary), undefined);

  const fakeConnectionError = Object.assign(new Error("not a Node system error"), { code: "ECONNREFUSED" });
  assert.equal(mapPostgresError(fakeConnectionError), undefined);
});
