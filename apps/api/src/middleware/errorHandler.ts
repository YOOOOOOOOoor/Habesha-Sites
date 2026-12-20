import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { makeApiErrorResponse } from "@habesha/contracts";
import { getDatabaseErrorDiagnostics, mapPostgresError } from "../database/postgresError.js";
import { TransactionCommittedCleanupError } from "../database/transactionErrors.js";
import { ApiError } from "../errors/apiError.js";
import { env } from "../config/env.js";

function sanitizeDevelopmentDiagnostic(value: string): string {
  return value
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/giu, "[redacted database URL]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, "Bearer [redacted]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/gu, "[redacted API key]")
    .replace(/\b(password|secret|api[_ -]?key|authorization|token)\b\s*[:=]\s*[^,\s;]+/giu, "$1=[redacted]")
    .slice(0, 5_000);
}

function safeDevelopmentError(error: unknown): { name: string; message: string; stack?: string; cause?: { name: string; message: string; stack?: string } } | undefined {
  if (!(error instanceof Error)) return { name: "UnknownError", message: "A non-Error value was thrown." };
  const cause = error.cause instanceof Error ? {
    name: error.cause.name.slice(0, 100),
    message: sanitizeDevelopmentDiagnostic(error.cause.message),
    ...(error.cause.stack ? { stack: sanitizeDevelopmentDiagnostic(error.cause.stack.split("\n").slice(0, 21).join("\n")) } : {}),
  } : undefined;
  return {
    name: error.name.slice(0, 100),
    message: sanitizeDevelopmentDiagnostic(error.message),
    ...(error.stack ? { stack: sanitizeDevelopmentDiagnostic(error.stack.split("\n").slice(0, 21).join("\n")) } : {}),
    ...(cause ? { cause } : {}),
  };
}

function operationName(request: Request): string {
  if (request.method === "POST" && /\/admin\/payments\/requests\/[^/]+\/review$/u.test(request.path)) {
    const decision = (request.body as { decision?: unknown } | undefined)?.decision;
    if (decision === "approve" || decision === "reject") return `admin_payment_review_${decision}`;
    return "admin_payment_review";
  }
  return "http_request";
}

export const attachRequestId: RequestHandler = (_request, response, next) => {
  const requestId = randomUUID();
  response.locals.requestId = requestId;
  response.setHeader("X-Request-Id", requestId);
  next();
};

export function createErrorHandler(
  logDiagnostic: (entry: string) => void = (entry) => console.error(entry),
  options: { developmentDiagnostics?: boolean } = {},
): ErrorRequestHandler {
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
    // Only body-parser size errors are "too large" here; the app's own 413s (image size, storage limits) keep their code and message.
    const tooLarge = !apiError && (candidate.type === "entity.too.large" || candidate.statusCode === 413 || candidate.status === 413);
    const invalidJson = error instanceof SyntaxError && (candidate.statusCode === 400 || candidate.status === 400);
    const status = apiError?.statusCode ?? (tooLarge ? 413 : invalidJson ? 400 : 500);
    const code = apiError?.code ?? (tooLarge ? "REQUEST_TOO_LARGE" : invalidJson ? "INVALID_JSON" : "INTERNAL_ERROR");
    const databaseDiagnostics = getDatabaseErrorDiagnostics(error);

    // Do not log arbitrary error objects or PostgreSQL message/detail/query fields.
    const diagnostic = JSON.stringify({
      requestId,
      operation: operationName(request),
      status,
      code,
      sqlState: databaseDiagnostics?.sqlState,
      constraint: databaseDiagnostics?.constraint,
      table: databaseDiagnostics?.table,
            column: databaseDiagnostics?.column,
      undefinedColumn: databaseDiagnostics?.undefinedColumn,
      undefinedRelation: databaseDiagnostics?.undefinedRelation,
      method: request.method,
      route: typeof request.route?.path === "string" ? request.route.path : undefined,
      category: databaseDiagnostics?.category ?? (
        apiError?.code === "DATABASE_UNAVAILABLE" ? "database" : apiError ? "application" : "internal"
      ),
      developmentError: (options.developmentDiagnostics ?? env.NODE_ENV === "development")
        && request.method === "GET"
        && request.path === "/api/v1/public/homepage/demo-template"
        ? safeDevelopmentError(error)
        : undefined,
    });
    try {
      logDiagnostic(diagnostic);
    } catch {
      // Logging must not prevent a safe response. Do not expose logger failures.
    }

    if (apiError?.code === "PUBLIC_WEBSITE_SOURCE_UNAVAILABLE"
      || request.path.startsWith("/site/") && apiError?.statusCode === 503) {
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
      ...(status < 500 && apiError?.details !== undefined ? { details: apiError.details } : {}),
      requestId,
    }));
  };
}

export const errorHandler = createErrorHandler();
