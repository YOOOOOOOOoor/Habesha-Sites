import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { requestCustomerPasswordReset, resetCustomerPassword } from "./customerPasswordRecovery.js";
import type { CustomerPasswordRecoveryMailer } from "./passwordRecoveryMailer.js";

const customerId = "fa23bc30-16a3-4888-93c7-c89d62b4f518";

function fakePool(options: { hasCustomer?: boolean } = {}) {
  const tokens = new Map<string, { userId: string; expiresAt: Date; used: boolean }>();
  const calls: string[] = [];
  let passwordHash = "old-hash";
  let sessionsRevoked = false;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id, email FROM public.users")) {
        return { rows: options.hasCustomer === false ? [] : [{ id: customerId, email: "luna@example.test" }], rowCount: options.hasCustomer === false ? 0 : 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.customer_password_reset_tokens SET used_at") && sql.includes("WHERE user_id")) {
        for (const token of tokens.values()) if (token.userId === values?.[0]) token.used = true;
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.customer_password_reset_tokens SET used_at") && sql.includes("WHERE token_hash")) {
        const token = tokens.get(String(values?.[0])); if (token) token.used = true;
        return { rows: [], rowCount: token ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.customer_password_reset_tokens")) {
        const [hash, userId] = values as [string, string, number];
        tokens.set(hash, { userId, expiresAt: new Date(Date.now() + 20 * 60_000), used: false });
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.customer_password_reset_tokens AS reset")) {
        const token = tokens.get(String(values?.[0]));
        return { rows: token && !token.used && token.expiresAt > new Date() ? [{ user_id: token.userId }] : [], rowCount: token && !token.used ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.users SET password_hash")) {
        passwordHash = String(values?.[1]);
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.user_sessions")) {
        sessionsRevoked = true;
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, tokens, calls, get passwordHash() { return passwordHash; }, get sessionsRevoked() { return sessionsRevoked; } };
}

test("reset email uses a one-time random token while only its hash is persisted", async () => {
  const fake = fakePool();
  let deliveredUrl = "";
  const mailer: CustomerPasswordRecoveryMailer = { configured: true, async sendResetLink(email, url) { assert.equal(email, "luna@example.test"); deliveredUrl = url; } };
  await requestCustomerPasswordReset({ email: " LUNA@example.test " }, mailer, "https://sites.example.test", fake.getPool);
  const url = new URL(deliveredUrl);
  assert.equal(url.origin, "https://sites.example.test");
  const token = url.searchParams.get("token");
  assert.match(token ?? "", /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(fake.tokens.has(createHash("sha256").update(token!).digest("hex")), true);
  assert.equal(fake.tokens.has(token!), false);
});

test("unknown customer reset requests do not send mail or expose an account result", async () => {
  const fake = fakePool({ hasCustomer: false });
  let sent = false;
  const mailer: CustomerPasswordRecoveryMailer = { configured: true, async sendResetLink() { sent = true; } };
  await requestCustomerPasswordReset({ email: "unknown@example.test" }, mailer, "https://sites.example.test", fake.getPool);
  assert.equal(sent, false);
  assert.equal(fake.tokens.size, 0);
});

test("reset completion is one-time, changes the password hash, and revokes all existing sessions", async () => {
  const fake = fakePool();
  let deliveredUrl = "";
  const mailer: CustomerPasswordRecoveryMailer = { configured: true, async sendResetLink(_email, url) { deliveredUrl = url; } };
  await requestCustomerPasswordReset({ email: "luna@example.test" }, mailer, "https://sites.example.test", fake.getPool);
  const token = new URL(deliveredUrl).searchParams.get("token")!;
  assert.equal(await resetCustomerPassword({ token, password: "new customer password" }, fake.getPool), true);
  assert.notEqual(fake.passwordHash, "old-hash");
  assert.equal(fake.sessionsRevoked, true);
  assert.equal(await resetCustomerPassword({ token, password: "another new password" }, fake.getPool), false);
});

test("email delivery failures invalidate the issued token without exposing account existence", async () => {
  const fake = fakePool();
  const mailer: CustomerPasswordRecoveryMailer = { configured: true, async sendResetLink() { throw new Error("SMTP credentials must not be logged"); } };
  await requestCustomerPasswordReset({ email: "luna@example.test" }, mailer, "https://sites.example.test", fake.getPool);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal([...fake.tokens.values()].every((token) => token.used), true);
});

test("recovery is unavailable without an email sender and performs no account lookup", async () => {
  const fake = fakePool();
  const mailer: CustomerPasswordRecoveryMailer = { configured: false, async sendResetLink() { throw new Error("not configured"); } };
  await assert.rejects(requestCustomerPasswordReset({ email: "luna@example.test" }, mailer, "https://sites.example.test", fake.getPool), { code: "PASSWORD_RECOVERY_UNAVAILABLE" });
  assert.equal(fake.calls.some((sql) => sql.startsWith("SELECT id, email FROM public.users")), false);
});
