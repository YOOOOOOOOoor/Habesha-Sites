import { config as loadDotEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const rootEnvPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../.env");
loadDotEnv({ path: rootEnvPath });

type NodeEnvironment = "development" | "test" | "production";

function readNodeEnvironment(value: string | undefined): NodeEnvironment {
  const normalized = value ?? "development";
  if (normalized === "development" || normalized === "test" || normalized === "production") {
    return normalized;
  }
  throw new Error("NODE_ENV must be development, test, or production.");
}

function readPort(value: string | undefined): number {
  if (value === undefined || value === "") return 3001;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

function readShutdownGracePeriod(value: string | undefined): number {
  if (value === undefined || value === "") return 10_000;
  const milliseconds = Number(value);
  if (!Number.isInteger(milliseconds) || milliseconds < 1_000 || milliseconds > 120_000) {
    throw new Error("SHUTDOWN_GRACE_PERIOD_MS must be an integer between 1000 and 120000.");
  }
  return milliseconds;
}

function readCorsOrigin(value: string | undefined, nodeEnvironment: NodeEnvironment): string {
  const origin = value?.trim();
  if (!origin) {
    if (nodeEnvironment === "production") {
      throw new Error("CORS_ORIGIN is required in production.");
    }
    if (nodeEnvironment === "test") {
      throw new Error("CORS_ORIGIN is required in test.");
    }
    return "http://localhost:5173";
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("CORS_ORIGIN must be a valid absolute origin URL.");
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.origin !== origin) {
    throw new Error("CORS_ORIGIN must contain only one HTTP or HTTPS origin.");
  }
  return origin;
}

function readDatabaseUrl(value: string | undefined): string | undefined {
  const databaseUrl = value?.trim();
  if (!databaseUrl) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL when provided.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol.");
  }
  return databaseUrl;
}

type DatabaseTargetClass = "development" | "test" | "production";

function readDatabaseTargetClass(value: string | undefined): DatabaseTargetClass | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === "development" || value === "test" || value === "production") return value;
  throw new Error("DATABASE_TARGET_CLASS must be development, test, or production when provided.");
}

export function parseEnvironment(source: NodeJS.ProcessEnv) {
  const NODE_ENV = readNodeEnvironment(source.NODE_ENV);
  return Object.freeze({
    NODE_ENV,
    PORT: readPort(source.PORT),
    SHUTDOWN_GRACE_PERIOD_MS: readShutdownGracePeriod(source.SHUTDOWN_GRACE_PERIOD_MS),
    CORS_ORIGIN: readCorsOrigin(source.CORS_ORIGIN, NODE_ENV),
    DATABASE_URL: readDatabaseUrl(source.DATABASE_URL),
    DATABASE_TARGET_CLASS: readDatabaseTargetClass(source.DATABASE_TARGET_CLASS),
  });
}

export const env = parseEnvironment(process.env);
