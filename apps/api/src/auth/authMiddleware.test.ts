import assert from "node:assert/strict";
import type { NextFunction, Request, Response } from "express";
import { test } from "node:test";
import { requirePlatformAdmin, type AuthenticatedUser } from "./authMiddleware.js";
import { ApiError } from "../errors/apiError.js";

function checkRole(user: AuthenticatedUser | undefined): unknown {
  const request = { authenticatedUser: user } as Request;
  let nextError: unknown;
  requirePlatformAdmin(request, {} as Response, ((error?: unknown) => {
    nextError = error;
  }) as NextFunction);
  return nextError;
}

test("platform-admin middleware allows an authenticated admin and rejects a non-admin", () => {
  assert.equal(checkRole({ id: "admin-id", email: "admin@example.test", displayName: "Admin", platformRole: "admin" }), undefined);

  const nonAdminError = checkRole({ id: "staff-id", email: "staff@example.test", displayName: "Staff", platformRole: "staff" });
  assert.ok(nonAdminError instanceof ApiError);
  assert.equal(nonAdminError.statusCode, 403);
  assert.equal(nonAdminError.code, "FORBIDDEN");
});

test("platform-admin middleware returns 401 when no authenticated identity is attached", () => {
  const error = checkRole(undefined);
  assert.ok(error instanceof ApiError);
  assert.equal(error.statusCode, 401);
  assert.equal(error.code, "UNAUTHENTICATED");
});
