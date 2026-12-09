import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  assertDatabaseTargetClass,
  assertConfirmedDatabaseTarget,
  createPoolAfterTargetValidation,
  databaseTargetIdentifier,
  type DatabaseTargetClass,
} from "../../apps/api/src/database/targetAuthorization.js";

export { assertDatabaseTargetClass, assertConfirmedDatabaseTarget, createPoolAfterTargetValidation, databaseTargetIdentifier };
export type { DatabaseTargetClass };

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
  /** Passing an error discards the client instead of returning it to the pool. */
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
  throughVersion?: string;
}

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
  let throughVersion: string | undefined;
  let allowProduction = false;
  for (let index = 1; index < args.length; index += 1) {
    if (args[index] === "--confirm-target") {
      if (confirmTarget || !args[index + 1] || args[index + 1].startsWith("--")) {
        throw new Error("--confirm-target must be provided exactly once with HOST/DB.");
      }
      confirmTarget = args[index + 1];
      index += 1;
    } else if (args[index] === "--through") {
      if (throughVersion !== undefined || !args[index + 1] || args[index + 1].startsWith("--")) {
        throw new Error("--through must be provided exactly once with a four-digit migration version.");
      }
      throughVersion = args[index + 1];
      if (!/^\d{4}$/u.test(throughVersion)) {
        throw new Error("--through must be a four-digit migration version.");
      }
      index += 1;
    } else if (args[index] === "--allow-production") {
      if (allowProduction) throw new Error("--allow-production may only be provided once.");
      allowProduction = true;
    } else {
      throw new Error(`Unknown migration option: ${args[index]}`);
    }
  }
  if (throughVersion !== undefined && command !== "up") {
    throw new Error("--through may only be used with the up command.");
  }
  return {
    command,
    confirmTarget,
    allowProduction,
    ...(throughVersion === undefined ? {} : { throughVersion }),
  };
}

/** Validate a requested target and return only migrations through it, inclusive. */
export function selectMigrationsThrough(
  migrations: MigrationFile[],
  version: string | undefined,
): MigrationFile[] {
  if (version === undefined) return migrations;
  if (!/^\d{4}$/u.test(version)) {
    throw new Error("--through must be a four-digit migration version.");
  }
  if (!migrations.some((migration) => migration.version === version)) {
    throw new Error(`Unknown migration version for --through: ${version}.`);
  }
  return migrations.filter((migration) => migration.version <= version);
}

export function assertMigrationTargetClass(
  targetClass: string | undefined,
  allowProduction: boolean,
): asserts targetClass is DatabaseTargetClass {
  assertDatabaseTargetClass(targetClass, allowProduction);
}

export class MigrationExecutionError extends Error {
  readonly rollbackFailed: boolean;
  readonly rollbackError?: unknown;

  constructor(
    migrationName: string,
    migrationError: unknown,
    rollbackFailed = false,
    rollbackError?: unknown,
  ) {
    super(
      rollbackFailed
        ? `Migration ${migrationName} failed and rollback also failed; the database connection was discarded.`
        : `Migration ${migrationName} failed; its transaction was rolled back.`,
      { cause: migrationError },
    );
    this.name = "MigrationExecutionError";
    this.rollbackFailed = rollbackFailed;
    this.rollbackError = rollbackError;
  }
}

export class HistoryTableInitializationError extends Error {
  readonly rollbackFailed = true;
  readonly rollbackError: unknown;

  constructor(initializationError: unknown, rollbackError: unknown) {
    super("Migration history-table initialization and rollback both failed; the database connection was discarded.", {
      cause: initializationError,
    });
    this.name = "HistoryTableInitializationError";
    this.rollbackError = rollbackError;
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
  beforeApply?: (pending: readonly MigrationFile[]) => Promise<void>,
): Promise<number> {
  const client = await pool.connect();
  let lockAcquired = false;
  let migrationError: unknown;
  let hasMigrationError = false;
  let discardConnectionError: Error | undefined;
  let appliedCount = 0;
  try {
    await client.query("SELECT pg_advisory_lock($1, $2)", [...MIGRATION_LOCK_KEYS]);
    lockAcquired = true;

    let initialPending: MigrationFile[] | undefined;
    if (beforeApply) {
      // Read the complete pending set while holding the advisory lock before
      // QA asks for approval. This avoids initializing migration history until
      // the operator has seen and confirmed the exact pending set.
      const initialStatuses = await getMigrationStatuses(client, migrations);
      assertHistoryIsConsistent(initialStatuses);
      initialPending = migrations.filter((migration) =>
        initialStatuses.some((status) => status.version === migration.version && status.status === "pending"),
      );
      await beforeApply(initialPending);
    }

    await client.query("BEGIN");
    try {
      await ensureHistoryTable(client);
      await client.query("COMMIT");
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        discardConnectionError = rollbackError instanceof Error
          ? rollbackError
          : new Error("History-table initialization rollback failed.", { cause: rollbackError });
        throw new HistoryTableInitializationError(error, rollbackError);
      }
      throw error;
    }

    const statuses = await getMigrationStatuses(client, migrations);
    assertHistoryIsConsistent(statuses);
    const pendingVersions = new Set(
      statuses.filter((status) => status.status === "pending").map((status) => status.version),
    );
    const pendingMigrations = migrations.filter((migration) => pendingVersions.has(migration.version));
    if (beforeApply && pendingMigrations.map((entry) => entry.version).join(",") !== initialPending?.map((entry) => entry.version).join(",")) {
      throw new Error("Migration history changed after QA confirmation; re-check status before applying any migrations.");
    }
    for (const migration of pendingMigrations) {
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
      } catch (error) {
        let rollbackFailed = false;
        let rollbackError: unknown;
        try {
          await client.query("ROLLBACK");
        } catch (failure) {
          rollbackFailed = true;
          rollbackError = failure;
          discardConnectionError = failure instanceof Error
            ? failure
            : new Error("Migration rollback failed.", { cause: failure });
        }
        throw new MigrationExecutionError(migration.name, error, rollbackFailed, rollbackError);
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
      const releaseError = discardConnectionError && cleanupError
        ? new AggregateError([discardConnectionError, cleanupError], "Database client cleanup failed.")
        : discardConnectionError ?? cleanupError;
      client.release(releaseError);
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
