import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { authenticateAdmin } from "./adminAuthentication.js";
import { hashAdminPassword } from "./passwordHasher.js";

const email = "admin@example.test";
const password = "correct horse battery staple";

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  platform_role: string;
  is_active: boolean;
}

function poolFor(row: UserRow | undefined, onQuery?: (sql: string, values?: unknown[]) => void) {
  let releaseError: Error | boolean | undefined;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      onQuery?.(sql, values);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 } as unknown as QueryResult<Row>;
    },
    release(error) { releaseError = error; },
  };
  const pool: ManagedDatabasePool = {
    async connect() { return client; },
    async end() {},
  };
  return { pool, getReleaseError: () => releaseError };
}

test("admin authentication normalizes email and returns only the safe admin identity", async () => {
  const passwordHash = await hashAdminPassword(password);
  let sql = "";
  let values: unknown[] | undefined;
  const fake = poolFor({
    id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91",
    email,
    display_name: "Platform Admin",
    password_hash: passwordHash,
    platform_role: "admin",
    is_active: true,
  }, (query, params) => { sql = query; values = params; });

  const result = await authenticateAdmin({ email: "  ADMIN@EXAMPLE.TEST ", password }, () => fake.pool);
  assert.equal(result.authenticated, true);
  if (!result.authenticated) assert.fail("Expected an authenticated admin.");
  assert.deepEqual(result.admin, {
    id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91",
    email,
    displayName: "Platform Admin",
    platformRole: "admin",
  });
  assert.deepEqual(values, [email]);
  assert.match(sql, /WHERE lower\(btrim\(email\)\) = \$1/u);
  assert.match(sql, /LIMIT 1/u);
  assert.equal("password_hash" in result, false);
  assert.equal(fake.getReleaseError(), undefined);
});

test("unknown, wrong-password, inactive, and non-admin accounts return the same failure", async () => {
  const passwordHash = await hashAdminPassword(password);
  const base: UserRow = {
    id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91",
    email,
    display_name: "Platform Admin",
    password_hash: passwordHash,
    platform_role: "admin",
    is_active: true,
  };
  const unknown = await authenticateAdmin({ email, password }, () => poolFor(undefined).pool);
  const wrongPassword = await authenticateAdmin({ email, password: "incorrect password here" }, () => poolFor(base).pool);
  const inactive = await authenticateAdmin({ email, password }, () => poolFor({ ...base, is_active: false }).pool);
  const nonAdmin = await authenticateAdmin({ email, password }, () => poolFor({ ...base, platform_role: "staff" }).pool);

  assert.deepEqual(unknown, wrongPassword);
  assert.deepEqual(unknown, inactive);
  assert.deepEqual(unknown, nonAdmin);
  assert.deepEqual(unknown, {
    authenticated: false,
    code: "INVALID_CREDENTIALS",
    message: "Email or password is incorrect.",
  });
});

test("query failure is rethrown and discards the checked-out client", async () => {
  const queryError = new Error("private database failure");
  let discardedWith: Error | boolean | undefined;
  const client: DatabaseClient = {
    async query() { throw queryError; },
    release(error) { discardedWith = error; },
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };

  await assert.rejects(authenticateAdmin({ email, password }, () => pool), (error) => error === queryError);
  assert.equal(discardedWith, queryError);
});
