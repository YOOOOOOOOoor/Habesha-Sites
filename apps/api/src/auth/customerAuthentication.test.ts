import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { authenticateCustomer, registerCustomer } from "./customerAuthentication.js";
import { verifyAdminPassword } from "./passwordHasher.js";

const customerId = "70c87cad-1db6-4052-9d82-2259f0b915a1";
const password = "a safe customer password";

function makePool(options: { role?: string; duplicate?: boolean } = {}) {
  let inserted: Record<string, unknown> | undefined;
  const transactionEvents: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) { transactionEvents.push(sql); return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>; }
      if (sql.startsWith("INSERT INTO public.users")) {
        if (options.duplicate) throw Object.assign(new Error("duplicate"), { code: "23505", constraint: "users_email_normalized_unique_idx" });
        inserted = { id: values?.[0], email: values?.[1], password_hash: values?.[2], display_name: values?.[3], platform_role: "client", is_active: true, created_at: new Date("2026-11-11T00:00:00Z") };
        return { rows: [inserted], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.customer_plan_assignments")) return { rows: [{ plan_key: "legacy_free" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id,email,display_name,password_hash")) {
        const row = inserted && { ...inserted, id: customerId, email: "customer@example.test", display_name: "Customer", platform_role: options.role ?? "client" };
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, getInserted: () => inserted, transactionEvents };
}

test("registration normalizes email, hashes the password, and returns safe customer fields", async () => {
  const fake = makePool();
  const account = await registerCustomer({ displayName: "  Customer  ", email: " Person@Example.Test ", password }, fake.getPool);
  assert.equal(account.email, "person@example.test");
  assert.equal(account.displayName, "Customer");
  assert.equal(account.platformRole, "client");
  assert.equal("password_hash" in account, false);
  assert.deepEqual(fake.transactionEvents, ["BEGIN", "COMMIT"]);
  const stored = fake.getInserted()!;
  assert.notEqual(stored.password_hash, password);
  assert.equal(await verifyAdminPassword(password, String(stored.password_hash)), true);
});

test("registration rejects invalid input and duplicate normalized email", async () => {
  const fake = makePool({ duplicate: true });
  await assert.rejects(registerCustomer({ displayName: "", email: "not-an-email", password: "short" }, fake.getPool));
  await assert.rejects(registerCustomer({ displayName: "Customer", email: "person@example.test", password }, fake.getPool), (error: unknown) => (error as { code?: string }).code === "EMAIL_ALREADY_REGISTERED");
});

test("registration rolls back if the unpaid draft plan assignment is missing", async () => {
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.users")) return { rows: [{ id: customerId, email: "customer@example.test", display_name: "Customer", platform_role: "client", created_at: new Date() }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.customer_plan_assignments")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await assert.rejects(registerCustomer({ displayName: "Customer", email: "customer@example.test", password }, () => pool), { code: "CUSTOMER_PLAN_UNAVAILABLE" });
});

test("customer login accepts only active client accounts and rejects wrong passwords and admins", async () => {
  const fake = makePool();
  await registerCustomer({ displayName: "Customer", email: "customer@example.test", password }, fake.getPool);
  assert.equal((await authenticateCustomer({ email: "CUSTOMER@example.test", password }, fake.getPool)).authenticated, true);
  assert.equal((await authenticateCustomer({ email: "customer@example.test", password: "wrong password value" }, fake.getPool)).authenticated, false);
  const admin = makePool({ role: "admin" });
  await registerCustomer({ displayName: "Customer", email: "customer@example.test", password }, admin.getPool);
  assert.equal((await authenticateCustomer({ email: "customer@example.test", password }, admin.getPool)).authenticated, false);
});
