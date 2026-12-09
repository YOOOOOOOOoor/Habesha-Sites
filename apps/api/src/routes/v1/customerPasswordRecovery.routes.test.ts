import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import type { QueryResult } from "pg";
import { env } from "../../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { LoginAttemptLimiter } from "../../auth/loginRateLimiter.js";
import type { CustomerPasswordRecoveryMailer } from "../../auth/passwordRecoveryMailer.js";
import { createApp } from "../../app.js";

function setup(options: { configured?: boolean; blocked?: boolean } = {}) {
  const calls: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      calls.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id, email FROM public.users")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected recovery query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const limiter: LoginAttemptLimiter = {
    async reserve() { return { allowed: !options.blocked, reservation: options.blocked ? undefined : { id: "1", accountKey: "a".repeat(64), sourceKey: "b".repeat(64) } }; },
    async clearAfterSuccess() {},
  };
  const mailer: CustomerPasswordRecoveryMailer = { configured: options.configured ?? true, async sendResetLink() {} };
  return { app: createApp({ databasePoolProvider: () => pool, loginAttemptLimiter: limiter, customerRecoveryMailer: mailer }), calls };
}

async function withServer(app: Express, run: (base: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { server.close(); await once(server, "close"); }
}

test("customer password reset request returns the same accepted response for an unknown email", async () => {
  const testApp = setup();
  await withServer(testApp.app, async (base) => {
    const response = await fetch(`${base}/api/v1/customer/password-reset/request`, {
      method: "POST", headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ email: "nobody@example.test" }),
    });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).data.accepted, true);
    assert.equal(testApp.calls.some((sql) => sql.startsWith("SELECT id, email FROM public.users")), true);
  });
});

test("password reset routes preserve origin validation and report unavailable mail configuration", async () => {
  const testApp = setup({ configured: false });
  await withServer(testApp.app, async (base) => {
    const rejected = await fetch(`${base}/api/v1/customer/password-reset/request`, {
      method: "POST", headers: { origin: "https://attacker.example", "content-type": "application/json" }, body: JSON.stringify({ email: "nobody@example.test" }),
    });
    assert.equal(rejected.status, 403);
    assert.equal(testApp.calls.length, 0);
    const unavailable = await fetch(`${base}/api/v1/customer/password-reset/request`, {
      method: "POST", headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ email: "nobody@example.test" }),
    });
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).code, "PASSWORD_RECOVERY_UNAVAILABLE");
    assert.equal(testApp.calls.length, 0);
  });
});
