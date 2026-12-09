import type { ManagedDatabasePool } from "./pool.js";
import { isIP } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { safeWorkerErrorCategory } from "./safeWorkerErrorCategory.js";
import { databaseTargetIdentifier } from "./targetAuthorization.js";

interface QaDatabaseConfig {
  host: string;
  port: number;
  database: string;
  role: string;
  postgresMajorVersion: number;
  dataDirectory: string;
}

function loadQaDatabaseConfig(): QaDatabaseConfig {
  const moduleDirectory = resolve(fileURLToPath(new URL(".", import.meta.url)));
  const candidates = [
    resolve(moduleDirectory, "qaDatabaseConfig.json"),
    resolve(process.cwd(), "src/database/qaDatabaseConfig.json"),
    resolve(process.cwd(), "apps/api/src/database/qaDatabaseConfig.json"),
  ];
  const configurationPath = candidates.find(existsSync);
  if (!configurationPath) throw new Error("The approved QA database configuration file is missing.");
  const parsed = JSON.parse(readFileSync(configurationPath, "utf8")) as QaDatabaseConfig;
  if (
    typeof parsed.host !== "string" || parsed.host !== "127.0.0.1"
    || !Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535
    || typeof parsed.database !== "string" || !parsed.database
    || typeof parsed.role !== "string" || !parsed.role
    || !Number.isInteger(parsed.postgresMajorVersion) || parsed.postgresMajorVersion < 1
    || typeof parsed.dataDirectory !== "string" || !parsed.dataDirectory
  ) throw new Error("The approved QA database configuration is invalid.");
  return parsed;
}

let cachedQaDatabaseConfig: QaDatabaseConfig | undefined;
export function getQaDatabaseConfig(): QaDatabaseConfig {
  cachedQaDatabaseConfig ??= loadQaDatabaseConfig();
  return cachedQaDatabaseConfig;
}

export function approvedQaDatabaseTarget(): string {
  const config = getQaDatabaseConfig();
  return `${config.host}:${config.port}/${config.database}`;
}

export function approvedQaDatabaseUrl(): string {
  const config = getQaDatabaseConfig();
  return `postgresql://${encodeURIComponent(config.role)}@${config.host}:${config.port}/${encodeURIComponent(config.database)}`;
}

export function assertApprovedQaDatabaseUrl(connectionString: string): void {
  try {
    const config = getQaDatabaseConfig();
    const parsed = new URL(connectionString);
    if (
      databaseTargetIdentifier(connectionString) !== approvedQaDatabaseTarget()
      || decodeURIComponent(parsed.username) !== config.role
      || parsed.password !== ""
    ) {
      throw new Error("Target mismatch.");
    }
  } catch {
    throw new Error("QA database configuration is invalid or does not match the approved target.");
  }
}

export class QaDatabaseIdentityError extends Error {
  constructor(readonly diagnostic: QaDatabaseDiagnostic, cause?: unknown) {
    super("QA database identity verification failed.");
    this.name = "QaDatabaseIdentityError";
    if (cause !== undefined) Object.defineProperty(this, "cause", { value: cause, configurable: true });
  }
}

export type QaDatabaseDiagnostic =
  | { kind: "connection_failure"; errorCategory: string }
  | { kind: "identity_query_failure"; errorCategory: string }
  | { kind: "identity_mismatch"; failedFields: readonly QaDatabaseIdentityField[] };

export type QaDatabaseIdentityField =
  | "current_user"
  | "current_database"
  | "inet_server_addr"
  | "inet_server_port"
  | "postgresql_major_version"
  | "data_directory";

export interface QaDatabaseIdentityClient {
  query<Row extends Record<string, unknown>>(sql: string): Promise<{ rows: Row[] }>;
  release(error?: Error | boolean): void;
}

function normalizeDataDirectory(value: string): string {
  return value.replace(/\\/gu, "/").replace(/\/+$/u, "").toLowerCase();
}

function isApprovedQaServerAddress(address: string | null): boolean {
  // PostgreSQL can include the full IPv4 host prefix in inet text output.
  if (address === "127.0.0.1" || address === "127.0.0.1/32") return true;
  if (!address || isIP(address) !== 6) return false;
  try {
    // PostgreSQL may render an IPv4 connection accepted on a dual-stack socket
    // as its IPv4-mapped IPv6 form. Canonicalize it, then allow only 127.0.0.1.
    return new URL(`http://[${address}]/`).hostname.toLowerCase() === "[::ffff:7f00:1]";
  } catch {
    return false;
  }
}

/** Verifies the identity of the exact checked-out connection without changing database state. */
export async function verifyQaDatabaseConnection(client: QaDatabaseIdentityClient): Promise<void> {
  const config = getQaDatabaseConfig();
  try {
    let result;
    try {
      result = await client.query<{
        login_role: string;
        database_name: string;
        server_address: string | null;
        server_port: number;
        server_version_num: number;
        data_directory: string;
      }>(`SELECT
        current_user AS login_role,
        current_database() AS database_name,
        inet_server_addr()::text AS server_address,
        inet_server_port() AS server_port,
        current_setting('server_version_num')::integer AS server_version_num,
        current_setting('data_directory') AS data_directory`);
    } catch (error) {
      throw new QaDatabaseIdentityError({
        kind: "identity_query_failure",
        errorCategory: safeWorkerErrorCategory(error),
      }, error);
    }

    const row = result.rows[0];
    const failedFields: QaDatabaseIdentityField[] = [];
    if (!row || row.login_role !== config.role) failedFields.push("current_user");
    if (!row || row.database_name !== config.database) failedFields.push("current_database");
    if (!row || !isApprovedQaServerAddress(row.server_address)) failedFields.push("inet_server_addr");
    if (!row || Number(row.server_port) !== config.port) failedFields.push("inet_server_port");
    if (!row || Math.floor(Number(row.server_version_num) / 10_000) !== config.postgresMajorVersion) {
      failedFields.push("postgresql_major_version");
    }
    if (
      !row
      || typeof row.data_directory !== "string"
      || normalizeDataDirectory(row.data_directory) !== normalizeDataDirectory(config.dataDirectory)
    ) {
      failedFields.push("data_directory");
    }
    if (failedFields.length) {
      throw new QaDatabaseIdentityError({ kind: "identity_mismatch", failedFields });
    }
  } catch (error) {
    if (error instanceof QaDatabaseIdentityError) throw error;
    throw new QaDatabaseIdentityError({
      kind: "identity_query_failure",
      errorCategory: safeWorkerErrorCategory(error),
    }, error);
  }
}

/** Verifies a live server connection without changing database state. */
export async function verifyQaDatabaseIdentity(pool: Pick<ManagedDatabasePool, "connect">): Promise<void> {
  let client: Awaited<ReturnType<typeof pool.connect>> | undefined;
  try {
    try {
      client = await pool.connect();
    } catch (error) {
      throw new QaDatabaseIdentityError({
        kind: "connection_failure",
        errorCategory: safeWorkerErrorCategory(error),
      }, error);
    }
    await verifyQaDatabaseConnection(client);
  } finally {
    client?.release();
  }
}
