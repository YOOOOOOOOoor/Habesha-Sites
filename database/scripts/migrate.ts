import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabasePool } from "../../apps/api/src/database/pool.js";
import { env } from "../../apps/api/src/config/env.js";
import {
  databaseTargetIdentifier,
  assertMigrationTargetClass,
  getMigrationStatuses,
  loadMigrationFiles,
  MigrationExecutionError,
  parseMigrationCommand,
  runMigrations,
  type MigrationPool,
} from "./migrationRunner.js";

const migrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../migrations");

function printUsage() {
  console.error("Usage:");
  console.error("  npm run db:migrate:status -- --confirm-target HOST/DB");
  console.error("  npm run db:migrate -- --confirm-target HOST/DB");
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

async function run(): Promise<void> {
  const options = parseMigrationCommand(process.argv.slice(2));
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured; no database connection was attempted.");

  const target = databaseTargetIdentifier(env.DATABASE_URL);
  if (options.confirmTarget !== target) {
    throw new Error(`Refusing to connect. Confirm the intended target with --confirm-target ${target}.`);
  }
  if (options.command === "up") assertMigrationTargetClass(env.DATABASE_TARGET_CLASS, options.allowProduction);

  const migrations = await loadMigrationFiles(migrationDirectory);
  console.log(`Database target confirmed: ${target}`);

  // Construct/connect only after an explicit command and exact target confirmation.
  const pool = createDatabasePool(env.DATABASE_URL) as unknown as MigrationPool & { end(): Promise<void> };
  try {
    if (options.command === "status") {
      await inspectStatus(pool, migrations);
      return;
    }

    const count = await runMigrations(pool, migrations, (migration) => {
      console.log(`Applying ${migration.filename}...`);
    });
    console.log(count === 0 ? "No pending migrations." : `Applied ${count} migration(s).`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error: unknown) => {
    if (
      error instanceof MigrationExecutionError ||
      (error instanceof Error && (error.message.startsWith("Migration history mismatch") || error.message.startsWith("Out-of-order migration history") || error.message.startsWith("DATABASE_URL") || error.message.startsWith("DATABASE_TARGET_CLASS") || error.message.startsWith("Set DATABASE_TARGET_CLASS") || error.message.startsWith("Specify ") || error.message.startsWith("--") || error.message.startsWith("Unknown migration option") || error.message.startsWith("Refusing to connect") || error.message.startsWith("Production migrations")))
    ) {
      console.error(error.message);
    } else {
      console.error("Migration command failed. Previously committed migrations remain applied; the current migration transaction is rolled back. Check the database target and trusted server logs.");
    }
    printUsage();
    process.exitCode = 1;
  });
}
