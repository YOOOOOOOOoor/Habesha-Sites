import { parseIntoClientConfig } from "pg-connection-string";

export type DatabaseTargetClass = "development" | "test" | "production";

/** Returns only the canonical host, port, and database name; credentials are never included. */
export function databaseTargetIdentifier(connectionString: string): string {
  let url: URL;
  let config: ReturnType<typeof parseIntoClientConfig>;
  try {
    url = new URL(connectionString);
    config = parseIntoClientConfig(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL with an unambiguous target.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol.");
  }

  const queryKeys = [...url.searchParams.keys()];
  const normalizedQueryKeys = queryKeys.map((key) => key.toLowerCase());
  if (new Set(normalizedQueryKeys).size !== normalizedQueryKeys.length) {
    throw new Error("DATABASE_URL must not contain repeated query options.");
  }
  const allowedQueryOptions = new Set([
    "application_name", "fallback_application_name", "connect_timeout", "sslmode",
    "ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat", "sslnegotiation",
  ]);
  if (normalizedQueryKeys.some((key) => !allowedQueryOptions.has(key))) {
    throw new Error("DATABASE_URL contains a target, service, credential, or unsupported connection-option override.");
  }

  const authorityHost = normalizeTargetHost(url.hostname);
  const configuredHost = normalizeTargetHost(String(config.host ?? ""));
  const configuredPort = Number(config.port);
  const database = String(config.database ?? "");
  if (!authorityHost || !configuredHost || configuredHost !== authorityHost || !url.pathname || url.pathname === "/") {
    throw new Error("DATABASE_URL must identify one unambiguous host and database.");
  }
  if (configuredHost.includes(",") || configuredHost.startsWith("/")) {
    throw new Error("DATABASE_URL must identify one TCP host; host lists and socket paths are not supported.");
  }
  if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
    throw new Error("DATABASE_URL must specify an explicit valid port to confirm its target safely.");
  }
  if (!String(config.user ?? "").trim()) {
    throw new Error("DATABASE_URL must identify a database user.");
  }
  if (!database || /[\u0000-\u001f\u007f]/u.test(database)) {
    throw new Error("DATABASE_URL must identify a valid database name.");
  }

  const displayHost = configuredHost.includes(":") ? `[${configuredHost}]` : configuredHost;
  return `${displayHost}:${configuredPort}/${encodeURIComponent(database)}`;
}

export function assertDatabaseTargetClass(
  targetClass: string | undefined,
  allowProduction: boolean,
): asserts targetClass is DatabaseTargetClass {
  if (targetClass !== "development" && targetClass !== "test" && targetClass !== "production") {
    throw new Error("Set DATABASE_TARGET_CLASS explicitly to development, test, or production before database writes.");
  }
  if (targetClass === "production" && !allowProduction) {
    throw new Error("Production database writes require the additional --allow-production flag.");
  }
}

export function assertProvisioningTargetClass(
  targetClass: string | undefined,
  allowProduction: boolean,
): void {
  if (targetClass !== "development" && targetClass !== "test" && targetClass !== "production") {
    throw new Error("Set DATABASE_TARGET_CLASS explicitly to development, test, or production before provisioning.");
  }
  if (targetClass === "production" && !allowProduction) {
    throw new Error("Production administrator provisioning requires the additional --allow-production flag.");
  }
}

export function createPoolAfterTargetValidation<Pool>(
  connectionString: string,
  confirmedTarget: string | undefined,
  authorize: () => void,
  createPool: (connectionString: string) => Pool,
): { target: string; pool: Pool } {
  const target = assertConfirmedDatabaseTarget(connectionString, confirmedTarget, authorize);
  return { target, pool: createPool(connectionString) };
}

export function assertConfirmedDatabaseTarget(
  connectionString: string,
  confirmedTarget: string | undefined,
  authorize: () => void,
): string {
  const target = databaseTargetIdentifier(connectionString);
  if (!confirmedTarget) throw new Error(`Refusing to connect. Provide --confirm-target ${target}.`);
  if (confirmedTarget !== target) {
    throw new Error(`Refusing to connect. Confirm the intended target with --confirm-target ${target}.`);
  }
  authorize();
  return target;
}

function normalizeTargetHost(host: string): string {
  return host.trim().replace(/^\[(.*)\]$/u, "$1").toLowerCase();
}
