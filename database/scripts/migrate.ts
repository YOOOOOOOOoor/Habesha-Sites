import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createDatabasePool } from "../../apps/api/src/database/pool.js";
import { env } from "../../apps/api/src/config/env.js";
import { assertApprovedQaDatabaseUrl, getQaDatabaseConfig, QaDatabaseIdentityError, verifyQaDatabaseConnection } from "../../apps/api/src/database/qaDatabase.js";
import { safeWorkerErrorCategory } from "../../apps/api/src/database/safeWorkerErrorCategory.js";
import {
  createPoolAfterTargetValidation,
  assertMigrationTargetClass,
  getMigrationStatuses,
  loadMigrationFiles,
  MigrationExecutionError,
  parseMigrationCommand,
  runMigrations,
  selectMigrationsThrough,
  type MigrationClient,
  type MigrationPool,
} from "./migrationRunner.js";

const migrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../migrations");

const POSTGRES_DIAGNOSTIC_FIELDS = ["message", "code", "detail", "hint", "where", "constraint"] as const;
type PostgresDiagnosticField = typeof POSTGRES_DIAGNOSTIC_FIELDS[number];
type DiagnosticWriter = (message: string) => void;

function diagnosticFields(error: unknown): Partial<Record<PostgresDiagnosticField, string>> {
  if (error === null || typeof error !== "object") return {};

  const source = error as Record<string, unknown>;
  const fields: Partial<Record<PostgresDiagnosticField, string>> = {};
  for (const field of POSTGRES_DIAGNOSTIC_FIELDS) {
    if (typeof source[field] === "string") fields[field] = source[field];
  }
  return fields;
}

function printPostgresDiagnostics(error: unknown, label: string, write: DiagnosticWriter): void {
  const fields = diagnosticFields(error);
  if (Object.keys(fields).length > 0) write(`${label}: ${JSON.stringify(fields)}`);
}

export class MigrationPoolCleanupError extends Error {
  constructor(cleanupError: unknown) {
    super("Migration pool cleanup failed.", { cause: cleanupError });
    this.name = "MigrationPoolCleanupError";
  }
}

/** Close the pool without allowing a cleanup failure to replace the migration failure. */
export async function closeMigrationPool(
  pool: { end(): Promise<void> },
  primaryFailureOccurred: boolean,
  write: DiagnosticWriter = console.error,
): Promise<void> {
  try {
    await pool.end();
  } catch (cleanupError) {
    if (!primaryFailureOccurred) throw new MigrationPoolCleanupError(cleanupError);
    write("Migration pool cleanup also failed; preserving the original operation error.");
    printPostgresDiagnostics(cleanupError, "Pool cleanup diagnostic", write);
  }
}

export function reportMigrationFailure(error: unknown, write: DiagnosticWriter = console.error): void {
  if (error instanceof QaDatabaseIdentityError) {
    if (error.diagnostic.kind === "identity_mismatch") {
      write(`QA live database identity did not match the approved configuration (fields=${error.diagnostic.failedFields.join(",")}); no migration operation was started.`);
    } else {
      write(`QA live database identity could not be verified (${error.diagnostic.errorCategory}); no migration operation was started.`);
    }
    return;
  }
  if (error instanceof MigrationExecutionError) {
    write(error.message);
    printPostgresDiagnostics(error.cause, "PostgreSQL migration diagnostic", write);
    if (error.rollbackFailed) {
      write("Migration rollback failed; the connection was discarded.");
      printPostgresDiagnostics(error.rollbackError, "PostgreSQL rollback diagnostic", write);
    }
    return;
  }

  if (error instanceof MigrationPoolCleanupError) {
    write(error.message);
    printPostgresDiagnostics(error.cause, "Pool cleanup diagnostic", write);
    return;
  }

  if (
    error instanceof Error && (error.message.startsWith("Migration history mismatch") || error.message.startsWith("Out-of-order migration history") || error.message.startsWith("Migration history changed after QA confirmation") || error.message.startsWith("DATABASE_URL") || error.message.startsWith("DATABASE_TARGET_CLASS") || error.message.startsWith("Set DATABASE_TARGET_CLASS") || error.message.startsWith("Specify ") || error.message.startsWith("--") || error.message.startsWith("Unknown migration option") || error.message.startsWith("Refusing to connect") || error.message.startsWith("Production migrations") || error.message.startsWith("Production database writes") || error.message.startsWith("QA migration application was not confirmed") || error.message.startsWith("The QA migration command requires"))
  ) {
    write(error.message);
  } else {
    write("Migration command failed. Previously committed migrations remain applied; the current migration transaction is rolled back. Check the database target and trusted server logs.");
  }
  printPostgresDiagnostics(error, "PostgreSQL diagnostic", write);
}

function printUsage() {
  console.error("Usage:");
  console.error("  npm run db:migrate:status -- --confirm-target HOST/DB");
  console.error("  npm run db:migrate -- --confirm-target HOST/DB");
  console.error("  npm run db:migrate -- --through VERSION --confirm-target HOST/DB");
  console.error("  Set DATABASE_TARGET_CLASS explicitly; production writes also require --allow-production.");
}

async function inspectStatus(pool: MigrationPool, migrations: Awaited<ReturnType<typeof loadMigrationFiles>>) {
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query("BEGIN READ ONLY");
    inTransaction = true;
    const statuses = await getMigrationStatuses(client, migrations);
    await client.query("COMMIT");
    inTransaction = false;
    if (statuses.length === 0) {
      console.log("No migration files found.");
      return;
    }
    for (const status of statuses) {
      console.log(`${status.version}  ${status.status.padEnd(19)} ${status.name}`);
    }
  } finally {
    if (inTransaction) await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
}

function createQaIdentityCheckedPool(pool: MigrationPool): MigrationPool {
  return {
    async connect() {
      let client: MigrationClient;
      try {
        client = await pool.connect();
      } catch (error) {
        throw new QaDatabaseIdentityError({
          kind: "connection_failure",
          errorCategory: safeWorkerErrorCategory(error),
        }, error);
      }
      try {
        await verifyQaDatabaseConnection(client as unknown as Parameters<typeof verifyQaDatabaseConnection>[0]);
        console.log("QA live database identity verified for the operation connection.");
        return client;
      } catch (error) {
        client.release(error instanceof Error ? error : new Error("QA database identity verification failed."));
        throw error;
      }
    },
  };
}

async function confirmQaMigrationApplication(pending: readonly import("./migrationRunner.js").MigrationFile[]): Promise<void> {
  const qaDatabase = getQaDatabaseConfig().database;
  console.log(`Complete pending migration list for verified QA database ${qaDatabase}:`);
  if (pending.length === 0) {
    console.log("No pending migrations.");
    return;
  }
  for (const migration of pending) console.log(`  ${migration.version}  ${migration.filename}`);
  console.log("This applies every pending local migration in sequence, including earlier migrations before any requested later version.");
  const interfaceHandle = createInterface({ input: stdin, output: stdout });
  let answer: string;
  try {
    answer = await interfaceHandle.question(`Type APPLY ${qaDatabase} to apply all ${pending.length} pending QA migrations: `);
  } finally {
    interfaceHandle.close();
  }
  if (answer.trim() !== `APPLY ${qaDatabase}`) {
    throw new Error("QA migration application was not confirmed; no migrations were applied.");
  }
}

async function run(requireQaMode = false): Promise<void> {
  const options = parseMigrationCommand(process.argv.slice(2));
  if (requireQaMode && env.HABESHA_RUNTIME_MODE !== "qa") {
    throw new Error("The QA migration command requires process-supplied HABESHA_RUNTIME_MODE=qa and cannot use the root development environment.");
  }
  if (env.HABESHA_RUNTIME_MODE === "qa") {
    if (env.DATABASE_TARGET_CLASS !== "test" || options.allowProduction) {
      throw new Error("QA migration operations require DATABASE_TARGET_CLASS=test and reject production authorization.");
    }
    if (!env.DATABASE_URL) throw new Error("The approved QA database URL is missing; no database connection was attempted.");
    assertApprovedQaDatabaseUrl(env.DATABASE_URL);
  }
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured; no database connection was attempted.");

  const discoveredMigrations = await loadMigrationFiles(migrationDirectory);
  // Resolve and validate the requested version before target validation can construct a pool.
  const migrations = selectMigrationsThrough(discoveredMigrations, options.throughVersion);
  const { target, pool } = createPoolAfterTargetValidation(
    env.DATABASE_URL,
    options.confirmTarget,
    () => {
      if (options.command === "up") assertMigrationTargetClass(env.DATABASE_TARGET_CLASS, options.allowProduction);
    },
    (connectionString) => createDatabasePool(connectionString) as unknown as MigrationPool & { end(): Promise<void> },
  );

  console.log(env.HABESHA_RUNTIME_MODE === "qa" ? `Requested QA database target: ${target}` : `Database target confirmed: ${target}`);
  const operationPool = env.HABESHA_RUNTIME_MODE === "qa" ? createQaIdentityCheckedPool(pool) : pool;

  // The pool is constructed only after exact target confirmation and write authorization.
  let operationFailed = false;
  try {
    if (options.command === "status") {
      await inspectStatus(operationPool, migrations);
      return;
    }

    const count = await runMigrations(
      operationPool,
      migrations,
      (migration) => console.log(`Applying ${migration.filename}...`),
      env.HABESHA_RUNTIME_MODE === "qa" ? confirmQaMigrationApplication : undefined,
    );
    console.log(count === 0 ? "No pending migrations." : `Applied ${count} migration(s).`);
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    await closeMigrationPool(pool, operationFailed);
  }
}

export function runQaMigrationCommand(): Promise<void> {
  return run(true);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error: unknown) => {
    reportMigrationFailure(error);
    printUsage();
    process.exitCode = 1;
  });
}
