import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { createApp } from "../../app.js";
import { env } from "../../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";

test("publication rejection endpoint requires an administrator session before resolving stale requests", async (context) => {
  const server = createServer(createApp({ databasePoolProvider: () => { throw new Error("Unauthenticated review must not query the database."); } }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/publication-approvals/00000000-0000-4000-8000-000000000001/review`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: env.CORS_ORIGIN },
    body: JSON.stringify({ decision: "reject", reason: "Stale request" }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json() as { code: string }).code, "UNAUTHENTICATED");
});

test("customer sessions cannot resolve stale publication requests", async (context) => {
  const customer: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>() {
      return { rows: [{ id: "session-id", secret_hash: "a".repeat(64), expires_at: new Date(Date.now() + 60_000), user_id: "00000000-0000-4000-8000-000000000001", email: "customer@example.test", display_name: "Customer", platform_role: "client", created_at: new Date(), should_touch: false }], rowCount: 1 } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return customer; }, async end() {} };
  const server = createServer(createApp({ databasePoolProvider: () => pool }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/publication-approvals/00000000-0000-4000-8000-000000000001/review`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: env.CORS_ORIGIN, cookie: `habesha_session=${"A".repeat(43)}` },
    body: JSON.stringify({ decision: "reject", reason: "Stale request" }),
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json() as { code: string }).code, "FORBIDDEN");
});
