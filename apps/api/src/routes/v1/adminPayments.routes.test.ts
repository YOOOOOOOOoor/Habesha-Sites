import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../../app.js";
import { AdminCashPaymentBodySchema } from "./adminPayments.routes.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";

const validCashBody = {
  idempotencyKey: "00000000-0000-4000-8000-000000000007",
  websiteId: "00000000-0000-4000-8000-000000000008",
  customerId: "00000000-0000-4000-8000-000000000001",
  planKey: "basic" as const,
  priceId: "00000000-0000-4000-8000-000000000004",
  amount: 250,
  currency: "ETB",
};

test("cash payment API validates supported timezone and microsecond timestamp forms", () => {
  for (const paidAt of [
    "2026-11-24T09:00:00Z",
    "2026-11-24T12:00:00+03:00",
    "2026-11-24T04:00:00-05:00",
    "2026-11-24T09:00:00.123456Z",
  ]) assert.equal(AdminCashPaymentBodySchema.safeParse({ ...validCashBody, paidAt }).success, true, paidAt);
  for (const paidAt of [
    "2026-02-30T09:00:00Z",
    "2026-11-24T09:00:00+14:01",
    "2026-11-24T09:00:00+24:00",
    "2026-11-24T09:00:00.1234567Z",
    "",
    "not-a-timestamp",
  ]) assert.equal(AdminCashPaymentBodySchema.safeParse({ ...validCashBody, paidAt }).success, false, paidAt);
  assert.equal(AdminCashPaymentBodySchema.safeParse(validCashBody).success, true, "omitted paidAt is allowed");
  assert.equal(AdminCashPaymentBodySchema.safeParse({ ...validCashBody, paidAt: null }).success, true, "null paidAt is allowed");
});

test("payment administration endpoints require a platform administrator session", async (context) => {
  const server = createServer(createApp({ databasePoolProvider: () => { throw new Error("Unauthenticated request must not query the database."); } }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  for (const path of ["/api/v1/admin/payments/accounts", "/api/v1/admin/payments/requests"]) {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
    assert.equal(response.status, 401);
    assert.equal((await response.json() as { code: string }).code, "UNAUTHENTICATED");
  }
});

test("customer sessions cannot access payment administration routes", async (context) => {
  const customer: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>() {
      return { rows: [{ id: "session-id", secret_hash: "a".repeat(64), expires_at: new Date(Date.now() + 60_000), user_id: "00000000-0000-4000-8000-000000000001", email: "customer@example.test", display_name: "Customer", platform_role: "client", created_at: new Date(), should_touch: false }], rowCount: 1 } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool = { async connect() { return customer; }, async end() {} } as ManagedDatabasePool;
  const server = createServer(createApp({ databasePoolProvider: () => pool }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/payments/requests`, { headers: { cookie: `habesha_session=${"A".repeat(43)}` } });
  assert.equal(response.status, 403);
  assert.equal((await response.json() as { code: string }).code, "FORBIDDEN");
});
