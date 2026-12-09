import { DatabaseError } from "pg";
import { ApiError } from "../errors/apiError.js";
import { TransactionRollbackError } from "./transactionErrors.js";

const CONNECTION_SYSTEM_CODES = new Set([
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "EAI_AGAIN",
  "ENETUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "ETIMEDOUT",
]);

const DATABASE_UNAVAILABLE_SQLSTATES = new Set([
  "53300", // too_many_connections
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
  "57P04", // database_dropped
]);

function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && !seen.has(current)) {
    chain.push(current);
    seen.add(current);
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}

function findPostgresError(error: unknown): DatabaseError | undefined {
  return errorChain(error).find((item): item is DatabaseError => item instanceof DatabaseError);
}

function isNativeConnectionError(error: unknown): error is NodeJS.ErrnoException {
  if (!(error instanceof Error)) return false;
  const candidate = error as NodeJS.ErrnoException;
  return typeof candidate.code === "string" && CONNECTION_SYSTEM_CODES.has(candidate.code) &&
    typeof candidate.errno === "number" && typeof candidate.syscall === "string";
}

export interface DatabaseErrorDiagnostics {
  category: "postgres" | "database-connection";
  sqlState?: string;
  constraint?: string;
  table?: string;
  column?: string;
  undefinedColumn?: string;
  undefinedRelation?: string;
}

function safeSchemaIdentifier(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 128 && /^[A-Za-z_][A-Za-z0-9_$]*$/u.test(value)
    ? value
    : undefined;
}

function safeRelationIdentifier(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 257
    && /^[A-Za-z_][A-Za-z0-9_$]*(?:\.[A-Za-z_][A-Za-z0-9_$]*)?$/u.test(value)
    ? value
    : undefined;
}

/** Returns only safely identified driver diagnostics suitable for allowlisted logs. */
export function getDatabaseErrorDiagnostics(error: unknown): DatabaseErrorDiagnostics | undefined {
  // If rollback itself failed, prefer that verified PostgreSQL SQLSTATE for
  // diagnostics while keeping the callback error primary for API mapping.
  const rollbackError = error instanceof TransactionRollbackError
    ? findPostgresError(error.rollbackError)
    : undefined;
  const postgresError = rollbackError ?? findPostgresError(error);
  if (postgresError) {
    const sqlState = postgresError.code;
    const undefinedColumnMatch = sqlState === "42703"
      ? /^column "([A-Za-z_][A-Za-z0-9_$]*)" does not exist$/u.exec(postgresError.message)
      : null;
    const undefinedRelationMatch = sqlState === "42P01"
      ? /^relation "([^"\r\n]{1,257})" does not exist$/u.exec(postgresError.message)
      : null;
    return {
      category: "postgres",
      ...(sqlState && /^[0-9A-Z]{5}$/.test(sqlState) ? { sqlState } : {}),
      ...(safeSchemaIdentifier(postgresError.constraint) ? { constraint: safeSchemaIdentifier(postgresError.constraint) } : {}),
      ...(safeSchemaIdentifier(postgresError.table) ? { table: safeSchemaIdentifier(postgresError.table) } : {}),
      ...(safeSchemaIdentifier(postgresError.column) ? { column: safeSchemaIdentifier(postgresError.column) } : {}),
      ...(undefinedColumnMatch ? { undefinedColumn: undefinedColumnMatch[1] } : {}),
      ...(undefinedRelationMatch && safeRelationIdentifier(undefinedRelationMatch[1])
        ? { undefinedRelation: safeRelationIdentifier(undefinedRelationMatch[1]) }
        : {}),
    };
  }
  if (errorChain(error).some(isNativeConnectionError)) {
    return { category: "database-connection" };
  }
  return undefined;
}

export function mapPostgresError(
  error: unknown,
  options: { invalidTextRepresentationIsClientFault?: boolean } = {},
): ApiError | undefined {
  const postgresError = findPostgresError(error);
  if (!postgresError) {
    if (errorChain(error).some(isNativeConnectionError)) {
      return new ApiError(
        503,
        "DATABASE_UNAVAILABLE",
        "The service is temporarily unavailable.",
        { cause: error },
      );
    }
    return undefined;
  }

  const sqlState = postgresError.code;
  const validSqlState = typeof sqlState === "string" && /^[0-9A-Z]{5}$/.test(sqlState);
  if (validSqlState && (sqlState.startsWith("08") || DATABASE_UNAVAILABLE_SQLSTATES.has(sqlState))) {
    return new ApiError(
      503,
      "DATABASE_UNAVAILABLE",
      "The service is temporarily unavailable.",
      { cause: error },
    );
  }

  if (sqlState === "23505") {
    return new ApiError(409, "RESOURCE_CONFLICT", "A resource with those values already exists.", { cause: error });
  }

  if (sqlState === "22P02" && options.invalidTextRepresentationIsClientFault === true) {
    return new ApiError(400, "INVALID_INPUT", "One or more submitted values are invalid.", { cause: error });
  }

  // Other constraint/data errors and unknown SQLSTATE values remain generic 500s.
  return new ApiError(500, "INTERNAL_ERROR", "An unexpected error occurred.", { cause: error });
}
