import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { makeApiErrorResponse } from "@habesha/contracts";
import { getDatabaseErrorDiagnostics, mapPostgresError } from "../database/postgresError.js";
import { TransactionCommittedCleanupError } from "../database/transactionErrors.js";
import { ApiError } from "../errors/apiError.js";

export const attachRequestId: RequestHandler = (_request, response, next) => {
  const requestId = randomUUID();
  response.locals.requestId = requestId;
  response.setHeader("X-Request-Id", requestId);
  next();
};

export function createErrorHandler(logDiagnostic: (entry: string) => void = (entry) => console.error(entry)): ErrorRequestHandler {
  return (error: unknown, request, response, _next) => {
    const requestId = response.locals.requestId ?? randomUUID();
    response.setHeader("X-Request-Id", requestId);

    const candidate = error as { status?: unknown; statusCode?: unknown; type?: unknown };
    const committedCleanup = error instanceof TransactionCommittedCleanupError;
    const apiError = error instanceof ApiError
      ? error
      : committedCleanup
        ? new ApiError(
          500,
          "TRANSACTION_COMMITTED_CLEANUP_FAILED",
          "The operation committed, but confirmation failed. Do not retry automatically.",
        )
        : mapPostgresError(error);
    const tooLarge = candidate.type === "entity.too.large" || candidate.statusCode === 413 || candidate.status === 413;
    const invalidJson = error instanceof SyntaxError && (candidate.statusCode === 400 || candidate.status === 400);
    const status = apiError?.statusCode ?? (tooLarge ? 413 : invalidJson ? 400 : 500);
    const code = apiError?.code ?? (tooLarge ? "REQUEST_TOO_LARGE" : invalidJson ? "INVALID_JSON" : "INTERNAL_ERROR");
    const databaseDiagnostics = getDatabaseErrorDiagnostics(error);

    // Do not log arbitrary error objects or PostgreSQL message/detail/query fields.
    const diagnostic = JSON.stringify({
      requestId,
      status,
      code,
      sqlState: databaseDiagnostics?.sqlState,
      category: databaseDiagnostics?.category ?? (
        apiError?.code === "DATABASE_UNAVAILABLE" ? "database" : apiError ? "application" : "internal"
      ),
    });
    try {
      logDiagnostic(diagnostic);
    } catch {
      // Logging must not prevent a safe response. Do not expose logger failures.
    }

    if (apiError?.code === "PUBLIC_WEBSITE_SOURCE_UNAVAILABLE") {
      response.status(503).type("html").send(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex\"><title>Website unavailable</title></head><body><main><h1>Website temporarily unavailable</h1><p>Please try again later.</p></main></body></html>",
      );
      return;
    }
    if (tooLarge) {
      response.status(413).json(makeApiErrorResponse({
        code: "REQUEST_TOO_LARGE",
        message: "The request body exceeds the allowed size.",
        requestId,
      }));
      return;
    }

    if (invalidJson) {
      response.status(400).json(makeApiErrorResponse({
        code: "INVALID_JSON",
        message: "The request body contains invalid JSON.",
        requestId,
      }));
      return;
    }

    if (request.path.startsWith("/site/")) {
      response.status(500).type("html").send(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex\"><title>Page unavailable</title></head><body><main><h1>We could not load this website</h1><p>Please try again later.</p></main></body></html>",
      );
      return;
    }
    response.status(status).json(makeApiErrorResponse({
      code,
      message: apiError?.message ?? "An unexpected error occurred.",
      requestId,
    }));
  };
}

export const errorHandler = createErrorHandler();
