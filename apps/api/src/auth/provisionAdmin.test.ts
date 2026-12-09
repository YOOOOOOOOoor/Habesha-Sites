import assert from "node:assert/strict";
import { test } from "node:test";
import { PassThrough, Writable } from "node:stream";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { TransactionRollbackError } from "../database/transaction.js";
import {
  InitialAdminAlreadyProvisionedError,
  InitialAdminEmailAlreadyUsedError,
  createProvisioningPoolAfterConfirmation,
  parseProvisionAdminCommand,
  provisionInitialAdmin,
  readMaskedPassword,
  validateProvisioningTarget,
} from "./provisionAdmin.js";

const profile = { email: "admin@example.test", displayName: "First Admin" };
const connectionString = "postgresql://admin-user:test-only-password@db.example:5432/habesha_test";
const confirmedTarget = "db.example:5432/habesha_test";

function fakePool(options: {
  adminExists?: boolean;
  emailExists?: boolean;
  insertError?: Error;
  rollbackError?: Error;
} = {}) {
  const events: string[] = [];
  const parameters: unknown[][] = [];
  let releaseError: Error | boolean | undefined;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      events.push(sql);
      if (values) parameters.push(values);
      if (sql === "ROLLBACK" && options.rollbackError) throw options.rollbackError;
      if (sql === "SELECT EXISTS (SELECT 1 FROM public.users WHERE platform_role = 'admin') AS already_exists") {
        return { rows: [{ already_exists: options.adminExists ?? false }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql === "SELECT EXISTS (SELECT 1 FROM public.users WHERE lower(btrim(email)) = $1) AS already_exists") {
        return { rows: [{ already_exists: options.emailExists ?? false }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.users")) {
        if (options.insertError) throw options.insertError;
        return {
          rows: [{ id: values?.[0], email: values?.[1], display_name: values?.[3], platform_role: "admin" }],
          rowCount: 1,
        } as unknown as QueryResult<Row>;
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    },
    release(error) { releaseError = error; },
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { pool, events, parameters, getReleaseError: () => releaseError };
}

test("provisions one active admin with normalized email in a locked transaction", async () => {
  const fake = fakePool();
  const result = await provisionInitialAdmin({ email: " ADMIN@EXAMPLE.TEST ", displayName: " First Admin " }, "argon2id hash", () => fake.pool);

  assert.deepEqual(fake.events, [
    "BEGIN",
    "SELECT pg_advisory_xact_lock($1, $2)",
    "SELECT EXISTS (SELECT 1 FROM public.users WHERE platform_role = 'admin') AS already_exists",
    "SELECT EXISTS (SELECT 1 FROM public.users WHERE lower(btrim(email)) = $1) AS already_exists",
    "INSERT INTO public.users\n        (id, email, password_hash, display_name, platform_role, is_active)\n       VALUES ($1, $2, $3, $4, 'admin', true)\n       RETURNING id, email, display_name, platform_role",
    "COMMIT",
  ]);
  assert.deepEqual(fake.parameters.slice(0, 2), [[731905, 12012], ["admin@example.test"]]);
  assert.deepEqual(fake.parameters[2], [result.id, "admin@example.test", "argon2id hash", "First Admin"]);
  assert.deepEqual(result, { id: result.id, email: "admin@example.test", displayName: "First Admin", platformRole: "admin" });
  assert.match(result.id, /^[0-9a-f-]{36}$/u);
  assert.equal(fake.getReleaseError(), undefined);
});

test("existing administrator blocks provisioning and rolls the transaction back", async () => {
  const fake = fakePool({ adminExists: true });
  await assert.rejects(provisionInitialAdmin(profile, "argon2id hash", () => fake.pool), InitialAdminAlreadyProvisionedError);
  assert.deepEqual(fake.events, [
    "BEGIN",
    "SELECT pg_advisory_xact_lock($1, $2)",
    "SELECT EXISTS (SELECT 1 FROM public.users WHERE platform_role = 'admin') AS already_exists",
    "ROLLBACK",
  ]);
  assert.equal(fake.events.some((sql) => sql.startsWith("INSERT")), false);
});

test("normalized email collision blocks provisioning", async () => {
  const fake = fakePool({ emailExists: true });
  await assert.rejects(provisionInitialAdmin(profile, "argon2id hash", () => fake.pool), InitialAdminEmailAlreadyUsedError);
  assert.equal(fake.events.at(-1), "ROLLBACK");
  assert.equal(fake.events.some((sql) => sql.startsWith("INSERT")), false);
});

test("insert failure is rolled back and keeps its original error", async () => {
  const insertError = new Error("private insert diagnostic");
  const fake = fakePool({ insertError });
  await assert.rejects(provisionInitialAdmin(profile, "argon2id hash", () => fake.pool), (error) => error === insertError);
  assert.equal(fake.events.at(-1), "ROLLBACK");
  assert.equal(fake.getReleaseError(), undefined);
});

test("rollback failure preserves both errors and discards the client", async () => {
  const insertError = new Error("private insert diagnostic");
  const rollbackError = new Error("private rollback diagnostic");
  const fake = fakePool({ insertError, rollbackError });
  await assert.rejects(provisionInitialAdmin(profile, "argon2id hash", () => fake.pool), (error) => {
    assert.ok(error instanceof TransactionRollbackError);
    assert.equal(error.cause, insertError);
    assert.equal(error.rollbackError, rollbackError);
    return true;
  });
  assert.equal(fake.events.at(-1), "ROLLBACK");
  assert.equal(fake.getReleaseError(), rollbackError);
});

test("provisioning requires an explicit target confirmation", () => {
  assert.throws(() => parseProvisionAdminCommand([]), /requires --confirm-target/u);
  assert.throws(() => parseProvisionAdminCommand(["--confirm-target"]), /provided exactly once/u);
  assert.throws(() => parseProvisionAdminCommand(["--confirm-target", confirmedTarget, "--confirm-target", confirmedTarget]), /provided exactly once/u);
});

test("wrong confirmations and unsafe or ambiguous URLs fail before pool construction", () => {
  const options = parseProvisionAdminCommand(["--confirm-target", confirmedTarget]);
  let poolConstructed = false;
  const construct = (url: string) => {
    poolConstructed = true;
    return fakePool().pool;
  };

  assert.throws(() => createProvisioningPoolAfterConfirmation(
    connectionString,
    { confirmTarget: undefined, allowProduction: false },
    "test",
    construct,
  ), /Provide --confirm-target/u);
  assert.throws(() => createProvisioningPoolAfterConfirmation(
    connectionString,
    { ...options, confirmTarget: "other.example:5432/habesha_test" },
    "test",
    construct,
  ), /Refusing to connect/u);
  const unsafeUrls = [
    "postgresql://user:pass@db.example:5432/app?host=other.example",
    "postgresql://user:pass@db.example:5432/app?port=5433",
    "postgresql://user:pass@db.example:5432/app?hostaddr=127.0.0.1",
    "postgresql://user:pass@db.example:5432/app?options=-c%20search_path%3Dother",
    "postgresql://user:pass@db.example:5432/app?service=other",
    "postgresql://user:pass@db.example:5432/app?database=other",
    "postgresql://user:pass@db.example:5432/app?user=other",
    "postgresql://user:pass@db.example:5432/app?host=db.example&host=db.example",
    "postgresql://user:pass@db1.example,db2.example:5432/app",
    "not-a-postgresql-url",
  ];
  for (const unsafeUrl of unsafeUrls) {
    assert.throws(() => validateProvisioningTarget(unsafeUrl, options, "test"));
  }
  assert.equal(poolConstructed, false);
});

test("production provisioning requires separate explicit authorization", () => {
  const options = parseProvisionAdminCommand(["--confirm-target", confirmedTarget]);
  let poolConstructed = false;
  const createPool = () => { poolConstructed = true; return fakePool().pool; };
  assert.throws(
    () => createProvisioningPoolAfterConfirmation(connectionString, options, "production", createPool),
    /--allow-production/u,
  );
  assert.equal(poolConstructed, false);
  assert.throws(
    () => createProvisioningPoolAfterConfirmation(connectionString, options, undefined, createPool),
    /DATABASE_TARGET_CLASS/u,
  );
  assert.equal(poolConstructed, false);
  const authorized = parseProvisionAdminCommand(["--confirm-target", confirmedTarget, "--allow-production"]);
  const result = createProvisioningPoolAfterConfirmation(connectionString, authorized, "production", createPool);
  assert.equal(result.target, confirmedTarget);
  assert.equal(poolConstructed, true);
});

test("a valid confirmed target proceeds through the existing provisioning flow without displaying credentials", async () => {
  const fake = fakePool();
  let displayedTarget = "";
  const options = parseProvisionAdminCommand(["--confirm-target", confirmedTarget]);
  const result = createProvisioningPoolAfterConfirmation(connectionString, options, "test", (url) => {
    assert.equal(url, connectionString);
    return fake.pool;
  });
  displayedTarget = result.target;
  const identity = await provisionInitialAdmin(profile, "argon2id hash", () => result.pool);
  assert.equal(identity.platformRole, "admin");
  assert.deepEqual(fake.events.slice(0, 2), ["BEGIN", "SELECT pg_advisory_xact_lock($1, $2)"]);
  assert.equal(displayedTarget, confirmedTarget);
  assert.equal(displayedTarget.includes("admin-user"), false);
  assert.equal(displayedTarget.includes("test-only-password"), false);
});

test("masked password input restores terminal mode and never echoes typed characters", async () => {
  const input = new PassThrough() as PassThrough & NodeJS.ReadStream & {
    isTTY: true;
    isRaw: boolean;
    setRawMode(mode: boolean): NodeJS.ReadStream;
  };
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = (mode) => { input.isRaw = mode; return input; };
  let outputText = "";
  const output = new Writable({ write(chunk, _encoding, callback) { outputText += chunk.toString(); callback(); } }) as unknown as NodeJS.WriteStream & { isTTY: true };
  output.isTTY = true;

  const passwordPromise = readMaskedPassword("Password: ", input, output);
  input.emit("keypress", "p", { name: "p" });
  input.emit("keypress", "a", { name: "a" });
  input.emit("keypress", "\r", { name: "return" });

  assert.equal(await passwordPromise, "pa");
  assert.equal(outputText, "Password: **\n");
  assert.equal(input.isRaw, false);
});
