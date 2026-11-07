import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  databaseTargetIdentifier,
  assertMigrationTargetClass,
  getMigrationStatuses,
  loadMigrationFiles,
  MigrationExecutionError,
  parseMigrationCommand,
  runMigrations,
  type MigrationClient,
  type MigrationFile,
  type MigrationPool,
  type MigrationQueryResult,
} from "./migrationRunner.js";

class FakeMigrationDatabase implements MigrationPool, MigrationClient {
  historyExists = false;
  readonly history = new Map<string, Record<string, unknown>>();
  readonly statements: string[] = [];
  readonly events: string[] = [];
  released = 0;
  failOn?: string;
  failUnlock = false;
  releaseErrors: Array<Error | undefined> = [];

  async connect(): Promise<MigrationClient> {
    return this;
  }

  release(error?: Error): void {
    this.released += 1;
    this.releaseErrors.push(error);
  }

  async query(sql: string, values: unknown[] = []): Promise<MigrationQueryResult> {
    const normalized = sql.trim().replace(/\s+/g, " ");
    this.events.push(normalized);
    if (normalized.startsWith("SELECT to_regclass")) {
      return { rows: [{ exists: this.historyExists }] };
    }
    if (normalized.startsWith("SELECT version, name, checksum, applied_at")) {
      return { rows: [...this.history.values()] };
    }
    if (normalized.startsWith("SELECT pg_advisory_unlock")) {
      if (this.failUnlock) throw new Error("fake unlock failure");
      return { rows: [{ pg_advisory_unlock: true }] };
    }
    if (normalized.startsWith("CREATE TABLE IF NOT EXISTS public.schema_migrations")) {
      this.historyExists = true;
      return { rows: [] };
    }
    if (normalized.startsWith("INSERT INTO public.schema_migrations")) {
      const [version, name, checksum] = values as [string, string, string];
      this.history.set(version, { version, name, checksum, applied_at: new Date("2026-01-01T00:00:00Z") });
      return { rows: [] };
    }
    if (sql.includes("-- deliberate-test-failure") || (this.failOn && sql.includes(this.failOn))) {
      throw new Error("fake SQL execution failure");
    }
    if (/^CREATE TABLE|^ALTER TABLE|^CREATE (?:INDEX|FUNCTION|TRIGGER)/m.test(sql.trim())) {
      this.statements.push(sql);
    }
    return { rows: [] };
  }
}

function migration(version: string, sql: string): MigrationFile {
  return {
    version,
    name: `${version}_test_migration`,
    filename: `${version}_test_migration.sql`,
    checksum: `${version}`.padEnd(64, "0"),
    sql,
  };
}

test("migration files use deterministic numeric ordering and reject duplicate sequences", async () => {
  const directory = await mkdtemp(join(tmpdir(), "habesha-migrations-"));
  try {
    await writeFile(join(directory, "0002_create_b.sql"), "SELECT 2;\n");
    await writeFile(join(directory, "0001_create_a.sql"), "SELECT 1;\n");
    const ordered = await loadMigrationFiles(directory);
    assert.deepEqual(ordered.map((entry) => entry.version), ["0001", "0002"]);

    await writeFile(join(directory, "0001_another_a.sql"), "SELECT 3;\n");
    await assert.rejects(loadMigrationFiles(directory), /Duplicate migration sequence/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("status inspection reports pending migrations without creating history", async () => {
  const fake = new FakeMigrationDatabase();
  const statuses = await getMigrationStatuses(fake, [migration("0001", "SELECT 1;")]);
  assert.deepEqual(statuses.map(({ version, status }) => ({ version, status })), [
    { version: "0001", status: "pending" },
  ]);
  assert.equal(fake.historyExists, false);
  assert.equal(fake.events.some((event) => event.startsWith("CREATE TABLE")), false);
});

test("migrations are recorded and skipped after the first successful transactional run", async () => {
  const fake = new FakeMigrationDatabase();
  const migrations = [migration("0001", "CREATE TABLE first_table (id integer);")];
  let applyingCount = 0;

  assert.equal(await runMigrations(fake, migrations, () => (applyingCount += 1)), 1);
  assert.equal(await runMigrations(fake, migrations, () => (applyingCount += 1)), 0);
  assert.equal(applyingCount, 1);
  assert.equal(fake.history.size, 1);
  assert.equal(fake.events.filter((event) => event === "BEGIN").length, 3);
  assert.equal(fake.events.filter((event) => event === "COMMIT").length, 3);
  assert.equal(fake.events.filter((event) => event.startsWith("SELECT pg_advisory_lock")).length, 2);
  assert.equal(fake.released, 2);
});

test("changed or missing applied migrations stop before executing new SQL", async () => {
  const fake = new FakeMigrationDatabase();
  fake.historyExists = true;
  fake.history.set("0001", {
    version: "0001",
    name: "0001_original_migration",
    checksum: "a".repeat(64),
    applied_at: new Date("2026-01-01T00:00:00Z"),
  });
  await assert.rejects(
    runMigrations(fake, [migration("0001", "CREATE TABLE changed_table (id integer);"), migration("0002", "SELECT 2;")]),
    /Migration history mismatch/,
  );
  assert.equal(fake.statements.length, 0);
  assert.equal(fake.released, 1);
});

test("out-of-order history stops instead of backfilling an earlier migration", async () => {
  const fake = new FakeMigrationDatabase();
  fake.historyExists = true;
  fake.history.set("0002", {
    version: "0002",
    name: "0002_test_migration",
    checksum: "0002".padEnd(64, "0"),
    applied_at: new Date("2026-01-01T00:00:00Z"),
  });

  await assert.rejects(
    runMigrations(fake, [migration("0001", "SELECT 1;"), migration("0002", "SELECT 2;")]),
    /Out-of-order migration history: 0002 is applied while an earlier local migration is pending/,
  );
  assert.equal(fake.events.some((event) => event.includes("SELECT 1;")), false);
});

test("a failed migration rolls back and stops before later migrations", async () => {
  const fake = new FakeMigrationDatabase();
  const migrations = [
    migration("0001", "CREATE TABLE first_table (id integer);"),
    migration("0002", "-- deliberate-test-failure\nCREATE TABLE second_table (id integer);"),
    migration("0003", "CREATE TABLE third_table (id integer);"),
  ];

  await assert.rejects(runMigrations(fake, migrations), MigrationExecutionError);
  assert.deepEqual([...fake.history.keys()], ["0001"]);
  assert.equal(fake.statements.some((sql) => sql.includes("third_table")), false);
  assert.equal(fake.events.filter((event) => event === "ROLLBACK").length, 1);
  assert.equal(fake.released, 1);
});

test("CLI requires explicit command and database-target confirmation", () => {
  assert.throws(() => parseMigrationCommand([]), /Specify exactly one/);
  assert.deepEqual(parseMigrationCommand(["status", "--confirm-target", "db.example:5432/habesha"]), {
    command: "status",
    confirmTarget: "db.example:5432/habesha",
    allowProduction: false,
  });
  assert.equal(databaseTargetIdentifier("postgresql://app:secret@DB.example:5432/habesha%20sites"), "db.example:5432/habesha%20sites");
  assert.equal(
    databaseTargetIdentifier("postgresql://app:secret@db.example:5432/habesha?host=db.example&port=5432"),
    "db.example:5432/habesha",
  );
  assert.throws(
    () => databaseTargetIdentifier("postgresql://app:secret@db.example:5432/habesha?host=other.example"),
    /host query option conflicts/,
  );
  assert.throws(
    () => databaseTargetIdentifier("postgresql://app:secret@db.example:5432/habesha?port=5433"),
    /port query option conflicts/,
  );
  assert.throws(
    () => databaseTargetIdentifier("postgresql://app:secret@db.example/habesha"),
    /explicit valid port/,
  );
  assert.throws(
    () => databaseTargetIdentifier("postgresql://app:secret@db.example:5432/habesha?database=other"),
    /database in the path/,
  );
  assert.throws(() => parseMigrationCommand(["up", "--unknown"]), /Unknown migration option/);
});

test("database write classification is explicit and independent of NODE_ENV", () => {
  assert.throws(() => assertMigrationTargetClass(undefined, false), /Set DATABASE_TARGET_CLASS explicitly/);
  assert.throws(() => assertMigrationTargetClass("staging", false), /Set DATABASE_TARGET_CLASS explicitly/);
  assert.throws(() => assertMigrationTargetClass("production", false), /--allow-production/);
  assert.doesNotThrow(() => assertMigrationTargetClass("production", true));

  const priorNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "development";
    assert.throws(() => assertMigrationTargetClass("production", false), /--allow-production/);
    process.env.NODE_ENV = "production";
    assert.doesNotThrow(() => assertMigrationTargetClass("development", false));
  } finally {
    if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorNodeEnv;
  }
});

test("advisory lock is confirmed and released on success", async () => {
  const fake = new FakeMigrationDatabase();
  await runMigrations(fake, []);
  assert.equal(fake.events.filter((event) => event.startsWith("SELECT pg_advisory_unlock")).length, 1);
  assert.deepEqual(fake.releaseErrors, [undefined]);
});

test("unlock failure discards the client and does not replace a migration error", async () => {
  const cleanupOnly = new FakeMigrationDatabase();
  cleanupOnly.failUnlock = true;
  await assert.rejects(runMigrations(cleanupOnly, []), /advisory-lock cleanup failed/);
  assert.match(cleanupOnly.releaseErrors[0]?.message ?? "", /fake unlock failure/);

  const migrationAndCleanup = new FakeMigrationDatabase();
  migrationAndCleanup.failUnlock = true;
  await assert.rejects(
    runMigrations(migrationAndCleanup, [migration("0001", "-- deliberate-test-failure\nSELECT 1;")]),
    MigrationExecutionError,
  );
  assert.match(migrationAndCleanup.releaseErrors[0]?.message ?? "", /fake unlock failure/);
});

test("approved SQL migrations contain the nine designed tables and integrity constraints", async () => {
  const migrationDirectory = fileURLToPath(new URL("../migrations", import.meta.url));
  const migrations = await loadMigrationFiles(migrationDirectory);
  const sql = (await Promise.all(migrations.map((entry) => readFile(join(migrationDirectory, entry.filename), "utf8")))).join("\n");
  const tables = [
    "users",
    "user_sessions",
    "websites",
    "website_drafts",
    "website_versions",
    "website_memberships",
    "ownership_transfers",
    "media_assets",
    "activity_events",
  ];
  for (const table of tables) assert.match(sql, new RegExp(`CREATE TABLE ${table} \\(`));
  assert.match(sql, /WHERE role = 'owner'/);
  assert.match(sql, /FOREIGN KEY \(id, published_version_id\)[\s\S]*DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql, /FOREIGN KEY \(website_id, source_version_id\)[\s\S]*REFERENCES website_versions \(website_id, id\)/);
  assert.match(sql, /BEFORE UPDATE OR DELETE ON website_versions/);
  assert.match(sql, /jsonb_typeof\(content_snapshot\) = 'object'/);
  assert.match(sql, /status IN \('active', 'suspended'\)/);
});
