import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { createApp } from "../../app.js";
import { env } from "../../config/env.js";

async function withServer(app: Express, run: (url: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("entitlement administration endpoints require an authenticated administrator", async () => {
  const pool = { async connect() { throw new Error("Unauthenticated requests must not query the database."); }, async end() {} } as ManagedDatabasePool;
  await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
    const response = await fetch(`${url}/api/v1/admin/entitlements/plans`);
    assert.equal(response.status, 401);
    const body = await response.json() as { code?: string };
    assert.equal(body.code, "UNAUTHENTICATED");
  });
});

test("customer-scoped override endpoints also require administrator authentication", async () => {
  const pool={async connect(){throw new Error("Unauthenticated customer override requests must not query the database.");},async end(){}} as ManagedDatabasePool;
  await withServer(createApp({databasePoolProvider:()=>pool}),async(url)=>{
    const list=await fetch(`${url}/api/v1/admin/entitlements/customer-overrides`);
    assert.equal(list.status,401);
    assert.equal((await list.json() as {code?:string}).code,"UNAUTHENTICATED");
    const create=await fetch(`${url}/api/v1/admin/entitlements/customer-overrides`,{method:"POST",headers:{"content-type":"application/json",origin:env.CORS_ORIGIN},body:JSON.stringify({customerUserId:"10000000-0000-4000-8000-000000000001",featureKey:"custom_pages",value:true,startsAt:"2026-11-26T00:00:00.000Z",expiresAt:"2026-12-26T00:00:00.000Z",reason:"Approved exception"})});
    assert.equal(create.status,401);
    assert.equal((await create.json() as {code?:string}).code,"UNAUTHENTICATED");
  });
});

test("an authenticated customer cannot retrieve administrator entitlement configuration", async () => {
  const secret = "a".repeat(43);
  const secretHash = createHash("sha256").update(secret).digest("hex");
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      if (sql.startsWith("WITH touched AS")) return {
        rows: [{ id: "50b0d584-7be4-4b75-8d92-cb6077a68741", secret_hash: secretHash, expires_at: new Date(Date.now() + 60_000), user_id: "fa23bc30-16a3-4888-93c7-c89d62b4f518", email: "customer@example.test", display_name: "Customer", platform_role: "client", should_touch: false }], rowCount: 1,
      } as unknown as QueryResult<Row>;
      throw new Error("Customer denial must happen before entitlement data is queried.");
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
    const response = await fetch(`${url}/api/v1/admin/entitlements/plans`, { headers: { cookie: `habesha_session=${secret}` } });
    assert.equal(response.status, 403);
    const body = await response.json() as { code?: string };
    assert.equal(body.code, "FORBIDDEN");
  });
});
