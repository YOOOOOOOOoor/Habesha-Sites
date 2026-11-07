import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseIntoClientConfig } from "pg-connection-string";

export interface MigrationFile {
  version: string;
  name: string;
  filename: string;
  checksum: string;
  sql: string;
}

export interface MigrationQueryResult {
  rows: Array<Record<string, unknown>>;
}

export interface MigrationClient {
  query(sql: string, values?: unknown[]): Promise<MigrationQueryResult>;
  release(error?: Error): void;
}

export interface MigrationPool {
  connect(): Promise<MigrationClient>;
}

export type MigrationStatus = {
  version: string;
  name: string;
  status: "pending" | "applied" | "checksum-mismatch" | "missing-local-file";
  appliedAt?: string;
};

export interface MigrationCommandOptions {
  command: "up" | "status";
  confirmTarget?: string;
  allowProduction: boolean;
}

export type DatabaseTargetClass = "development" | "test" | "production";

interface AppliedMigration {
  version: string;
  name: string;
  checksum: string;
  applied_at: Date | string;
}

const HISTORY_TABLE = "public.schema_migrations";
const MIGRATION_LOCK_KEYS = [731904, 42] as const;
const MIGRATION_FILENAME = /^(\d{4})_([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\.sql$/;

export function parseMigrationCommand(args: string[]): MigrationCommandOptions {
  const command = args[0];
  if (command !== "up" && command !== "status") {
    throw new Error("Specify exactly one migration command: up or status.");
  }

  let confirmTarget: string | undefined;
  let allowProduction = false;
  for (let index = 1; index < args.length; index += 1) {
    if (args[index] === "--confirm-target") {
      if (confirmTarget || !args[index + 1] || args[index + 1].startsWith("--")) {
        throw new Error("--confirm-target must be provided exactly once with HOST/DB.");
      }
      confirmTarget = args[index + 1];
      index += 1;
    } else if (args[index] === "--allow-production") {
      if (allowProduction) throw new Error("--allow-production may only be provided once.");
      allowProduction = true;
    } else {
      throw new Error(`Unknown migration option: ${args[index]}`);
    }
  }
  return { command, confirmTarget, allowProduction };
}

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

  for (const key of ["host", "port", "db", "database", "hostaddr"]) {
    if (url.searchParams.getAll(key).length > 1) {
      throw new Error(`DATABASE_URL contains repeated ${key} target options.`);
    }
  }
  if (url.searchParams.has("db") || url.searchParams.has("database") || url.searchParams.has("hostaddr")) {
    throw new Error("DATABASE_URL must identify its database in the path and must not use hostaddr/db overrides.");
  }

  const authorityHost = normalizeTargetHost(url.hostname);
  const configuredHost = normalizeTargetHost(String(config.host ?? ""));
  const queryHost = normalizeTargetHost(url.searchParams.get("host") ?? "");
  if (!authorityHost || !configuredHost || !url.pathname || url.pathname === "/") {
    throw new Error("DATABASE_URL must identify a host and database.");
  }
  if (queryHost && queryHost !== authorityHost) {
    throw new Error("DATABASE_URL host query option conflicts with its URL host; use one host only.");
  }
  if (configuredHost !== authorityHost) {
    throw new Error("DATABASE_URL effective host does not match its URL host.");
  }
  if (configuredHost.includes(",") || configuredHost.startsWith("/")) {
    throw new Error("DATABASE_URL must identify one TCP host; host lists and socket paths are not supported.");
  }

  const queryPorts = url.searchParams.getAll("port");
  if (queryPorts.length > 1) throw new Error("DATABASE_URL contains repeated port target options.");
  const urlPort = url.port ? Number(url.port) : undefined;
  const queryPort = queryPorts[0] ? Number(queryPorts[0]) : undefined;
  if (urlPort && queryPort && urlPort !== queryPort) {
    throw new Error("DATABASE_URL port query option conflicts with its URL port; use one port only.");
  }
  const effectivePort = Number(config.port);
  if (!Number.isInteger(effectivePort) || effectivePort < 1 || effectivePort > 65535) {
    throw new Error("DATABASE_URL must specify an explicit valid port to confirm its target safely.");
  }

  const database = String(config.database ?? "");
  if (!database || /[\u0000-\u001f\u007f]/.test(database)) {
    throw new Error("DATABASE_URL must identify a valid database name.");
  }
  const displayHost = configuredHost.includes(":") ? `[${configuredHost}]` : configuredHost;
  return `${displayHost}:${effectivePort}/${encodeURIComponent(database)}`;
}

function normalizeTargetHost(host: string): string {
  return host.trim().replace(/^\[(.*)\]$/, "$1").toLowerCase();
}

export function assertMigrationTargetClass(
  targetClass: string | undefined,
  allowProduction: boolean,
): asserts targetClass is DatabaseTargetClass {
  if (targetClass !== "development" && targetClass !== "test" && targetClass !== "production") {
    throw new Error("Set DATABASE_TARGET_CLASS explicitly to development, test, or production before migration writes.");
  }
  if (targetClass === "production" && !allowProduction) {
    throw new Error("Production migrations require the additional --allow-production flag.");
  }
}

export class MigrationExecutionError extends Error {
  constructor(migrationName: string) {
    super(`Migration ${migrationName} failed; its transaction was rolled back.`);
    this.name = "MigrationExecutionError";
  }
}

export async function loadMigrationFiles(directory: string): Promise<MigrationFile[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const sqlEntries = entries.filter((entry) => entry.name.toLowerCase().endsWith(".sql"));
  const migrations: MigrationFile[] = [];

  for (const entry of sqlEntries) {
    const match = MIGRATION_FILENAME.exec(entry.name);
    if (!match || !entry.isFile()) {
      throw new Error(`Invalid migration file name or file type: ${entry.name}`);
    }

    const sql = await readFile(join(directory, entry.name), "utf8");
    if (sql.trim().length === 0) throw new Error(`Migration file is empty: ${entry.name}`);
    migrations.push({
      version: match[1],
      name: basename(entry.name, ".sql"),
      filename: entry.name,
      checksum: createHash("sha256").update(sql).digest("hex"),
      sql,
    });
  }

  migrations.sort((left, right) => left.version.localeCompare(right.version));
  for (let index = 1; index < migrations.length; index += 1) {
    if (migrations[index - 1].version === migrations[index].version) {
      throw new Error(`Duplicate migration sequence: ${migrations[index].version}`);
    }
  }
  return migrations;
}

async function readAppliedMigrations(client: MigrationClient): Promise<AppliedMigration[]> {
  const table = await client.query(`SELECT to_regclass('${HISTORY_TABLE}') IS NOT NULL AS exists`);
  if (table.rows[0]?.exists !== true) return [];
  const result = await client.query(
    `SELECT version, name, checksum, applied_at FROM ${HISTORY_TABLE} ORDER BY version`,
  );
  return result.rows as unknown as AppliedMigration[];
}

export async function getMigrationStatuses(
  client: MigrationClient,
  migrations: MigrationFile[],
): Promise<MigrationStatus[]> {
  const applied = await readAppliedMigrations(client);
  const appliedByVersion = new Map(applied.map((entry) => [entry.version, entry]));
  const localVersions = new Set(migrations.map((migration) => migration.version));
  const statuses: MigrationStatus[] = migrations.map((migration) => {
    const record = appliedByVersion.get(migration.version);
    if (!record) return { version: migration.version, name: migration.name, status: "pending" };
    return {
      version: migration.version,
      name: migration.name,
      status: record.name === migration.name && record.checksum === migration.checksum
        ? "applied"
        : "checksum-mismatch",
      appliedAt: new Date(record.applied_at).toISOString(),
    };
  });

  for (const record of applied) {
    if (!localVersions.has(record.version)) {
      statuses.push({
        version: record.version,
        name: record.name,
        status: "missing-local-file",
        appliedAt: new Date(record.applied_at).toISOString(),
      });
    }
  }
  return statuses.sort((left, right) => left.version.localeCompare(right.version));
}

async function ensureHistoryTable(client: MigrationClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${HISTORY_TABLE} (
      version text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL CHECK (char_length(checksum) = 64),
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
}

function assertHistoryIsConsistent(statuses: MigrationStatus[]): void {
  const inconsistent = statuses.find((status) =>
    status.status === "checksum-mismatch" || status.status === "missing-local-file",
  );
  if (inconsistent) {
    throw new Error(
      `Migration history mismatch at ${inconsistent.version} (${inconsistent.name}); restore the original migration file or review the database history before continuing.`,
    );
  }

  let sawPending = false;
  for (const status of statuses) {
    if (status.status === "pending") {
      sawPending = true;
    } else if (status.status === "applied" && sawPending) {
      throw new Error(
        `Out-of-order migration history: ${status.version} is applied while an earlier local migration is pending; review the database history manually.`,
      );
    }
  }
}

export async function runMigrations(
  pool: MigrationPool,
  migrations: MigrationFile[],
  onApplying: (migration: MigrationFile) => void = () => undefined,
): Promise<number> {
  const client = await pool.connect();
  let lockAcquired = false;
  let migrationError: unknown;
  let hasMigrationError = false;
  let appliedCount = 0;
  try {
    await client.query("SELECT pg_advisory_lock($1, $2)", [...MIGRATION_LOCK_KEYS]);
    lockAcquired = true;

    await client.query("BEGIN");
    try {
      await ensureHistoryTable(client);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }

    const statuses = await getMigrationStatuses(client, migrations);
    assertHistoryIsConsistent(statuses);
    const pendingVersions = new Set(
      statuses.filter((status) => status.status === "pending").map((status) => status.version),
    );
    for (const migration of migrations) {
      if (!pendingVersions.has(migration.version)) continue;
      onApplying(migration);
      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL search_path TO public");
        await client.query(migration.sql);
        await client.query(
          `INSERT INTO ${HISTORY_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`,
          [migration.version, migration.name, migration.checksum],
        );
        await client.query("COMMIT");
        appliedCount += 1;
      } catch {
        await client.query("ROLLBACK").catch(() => undefined);
        throw new MigrationExecutionError(migration.name);
      }
    }

  } catch (error) {
    migrationError = error;
    hasMigrationError = true;
  } finally {
    let cleanupError: Error | undefined;
    if (lockAcquired) {
      try {
        const result = await client.query("SELECT pg_advisory_unlock($1, $2)", [...MIGRATION_LOCK_KEYS]);
        if (result.rows[0]?.pg_advisory_unlock !== true) {
          throw new Error("PostgreSQL did not confirm advisory-lock release.");
        }
      } catch (error) {
        cleanupError = error instanceof Error ? error : new Error("Advisory-lock release failed.");
      }
    }
    try {
      client.release(cleanupError);
    } catch (error) {
      cleanupError ??= error instanceof Error ? error : new Error("Database client release failed.");
    }
    if (!hasMigrationError && cleanupError) {
      throw new Error("Migration work completed, but advisory-lock cleanup failed; the connection was discarded.", {
        cause: cleanupError,
      });
    }
  }

  if (hasMigrationError) throw migrationError;
  return appliedCount;
}
