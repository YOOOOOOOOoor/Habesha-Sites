import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import type { QueryResult } from "pg";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { LoginAttemptLimiter } from "../../auth/loginRateLimiter.js";

function makeApp(blocked = false) {
  const users = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, { id: string; userId: string; secretHash: string; expiresAt: Date; createdAt: Date; lastSeenAt: Date; revoked: boolean }>();
  let notificationUserId: string | undefined;
  let notificationReadAt: Date | null = null;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (sql.startsWith("INSERT INTO public.users")) {
        const [id, email, password_hash, display_name] = values as string[];
        if (users.has(email)) throw Object.assign(new Error("duplicate"), { code: "23505", constraint: "users_email_normalized_unique_idx" });
        const user = { id, email, password_hash, display_name, platform_role: "client", is_active: true, created_at: new Date("2026-11-11T00:00:00Z") };
        users.set(email, user);
        notificationUserId = id;
        return { rows: [user], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.customer_plan_assignments")) return { rows: [{ plan_key: "legacy_free" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id, email, display_name, created_at FROM public.users")) {
        const user = [...users.values()].find((candidate) => candidate.id === values?.[0] && candidate.platform_role === "client" && candidate.is_active);
        return { rows: user ? [user] : [], rowCount: user ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT id,email,display_name,password_hash")) {
        const user = users.get(String(values?.[0]));
        return { rows: user ? [user] : [], rowCount: user ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.users SET display_name")) {
        const [id, displayName] = values as string[];
        const user = [...users.values()].find((candidate) => candidate.id === id && candidate.platform_role === "client" && candidate.is_active);
        if (user) user.display_name = displayName;
        return { rows: user ? [{ id: user.id, email: user.email, display_name: user.display_name, platform_role: user.platform_role, created_at: user.created_at }] : [], rowCount: user ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT notification.id,notification.notification_type,notification.title,notification.message")) {
        const rows = values?.[0] === notificationUserId ? [{ id: "00000000-0000-4000-8000-000000000099", notification_type: "account_activation", title: "Website ownership assigned", message: "You are now the owner.", target_path: "/customer/dashboard", created_at: new Date("2026-11-11T00:00:00Z"), read_at: notificationReadAt }] : [];
        return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
      }
      if (sql.includes("count(*)::int AS total FROM public.customer_notifications")) {
        return { rows: [{ total: values?.[0] === notificationUserId ? 1 : 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("unread_count FROM public.customer_notifications")) {
        return { rows: [{ unread_count: values?.[0] === notificationUserId && notificationReadAt === null ? 1 : 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.customer_notifications AS notification SET read_at=clock_timestamp()")) {
        const updated = values?.[0] === notificationUserId && notificationReadAt === null;
        if (updated) notificationReadAt = new Date("2026-11-12T00:00:00Z");
        return { rows: [], rowCount: updated ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.user_sessions")) {
        const [id, userId, secretHash] = values as string[];
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + 5 * 24 * 60 * 60 * 1000);
        sessions.set(secretHash, { id, userId, secretHash, expiresAt, createdAt, lastSeenAt: createdAt, revoked: false });
        return { rows: [{ expires_at: expiresAt, created_at: createdAt }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("WITH touched AS")) {
        const session = sessions.get(String(values?.[0]));
        const user = [...users.values()].find((candidate) => candidate.id === session?.userId);
        const valid = session && !session.revoked && user?.is_active === true && session.expiresAt > new Date();
        if (valid) session.lastSeenAt = new Date();
        return { rows: valid ? [{ id: session.id, secret_hash: session.secretHash, expires_at: session.expiresAt, created_at: session.createdAt, last_seen_at: session.lastSeenAt, user_id: user.id, email: user.email, display_name: user.display_name, platform_role: user.platform_role, account_created_at: user.created_at }] : [], rowCount: valid ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT membership.role, owner.user_id AS owner_id FROM public.website_memberships")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.user_sessions")) {
        const secretHash = sql.includes("WHERE user_id = $1 AND secret_hash = $2") ? String(values?.[1]) : String(values?.[0]);
        const session = sessions.get(secretHash);
        if (session) session.revoked = true;
        return { rows: [], rowCount: session ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const limiter: LoginAttemptLimiter = { async reserve() { return blocked ? { allowed: false } : { allowed: true, reservation: { id: "1", accountKey: "a", sourceKey: "b" } }; }, async clearAfterSuccess() {} };
  return { app: createApp({ databasePoolProvider: () => pool, loginAttemptLimiter: limiter, trustedProxyCidrs: [] }), users, sessions };
}

async function withServer(app: Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address === "object");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { server.close(); await once(server, "close"); }
}

test("customer registration, login, safe me, CSRF logout, and duplicate rejection work over HTTP", async () => {
  const fake = makeApp();
  await withServer(fake.app, async (base) => {
    const origin = env.CORS_ORIGIN;
    const registration = await fetch(`${base}/api/v1/customer/register`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ displayName: "Customer", email: " Test@Example.Test ", password: "a sufficiently long password" }) });
    assert.equal(registration.status, 201);
    const data = (await registration.json()).data;
    assert.equal(data.customer.platformRole, "client");
    assert.equal(data.customer.email, "test@example.test");
    assert.equal("password_hash" in data.customer, false);
    assert.match(registration.headers.get("set-cookie") ?? "", /HttpOnly/u);
    const initialCookie = registration.headers.get("set-cookie") ?? "";
    const initialMaxAge = Number(initialCookie.match(/Max-Age=(\d+)/u)?.[1]);
    assert.ok(initialMaxAge > 259190 && initialMaxAge <= 259200, "initial customer cookie reflects a three-day idle deadline");
    const cookie = registration.headers.get("set-cookie")!.split(";", 1)[0];
    const secret = cookie.split("=", 2)[1]!;
    const hash = createHash("sha256").update(secret).digest("hex");
    assert.equal(fake.sessions.has(hash), true);

    const me = await fetch(`${base}/api/v1/customer/me`, { headers: { cookie } });
    assert.equal(me.status, 200);
    assert.match(me.headers.get("set-cookie") ?? "", /Max-Age=\d+/u, "authenticated customer activity refreshes the cookie");
    assert.equal((await me.json()).data.customer.displayName, "Customer");
    const notifications = await fetch(`${base}/api/v1/customer/notifications?limit=20&offset=0`, { headers: { cookie } });
    assert.equal(notifications.status, 200);
    assert.equal((await notifications.json()).data.notifications[0].type, "account_activation");
    const unread = await fetch(`${base}/api/v1/customer/notifications/unread-count`, { headers: { cookie } });
    assert.equal((await unread.json()).data.unreadCount, 1);
    const markAll = await fetch(`${base}/api/v1/customer/notifications/read-all`, { method: "POST", headers: { origin, cookie, "x-csrf-token": data.csrfToken } });
    assert.equal(markAll.status, 200);
    assert.deepEqual((await markAll.json()).data, { updated: 1 });
    const notificationsAfterRead = await fetch(`${base}/api/v1/customer/notifications?limit=20&offset=0`, { headers: { cookie } });
    assert.ok((await notificationsAfterRead.json()).data.notifications[0].readAt);
    const unreadAfterRead = await fetch(`${base}/api/v1/customer/notifications/unread-count`, { headers: { cookie } });
    assert.equal((await unreadAfterRead.json()).data.unreadCount, 0);
    const duplicate = await fetch(`${base}/api/v1/customer/register`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ displayName: "Other", email: "test@example.test", password: "a sufficiently long password" }) });
    assert.equal(duplicate.status, 409);
    const invalid = await fetch(`${base}/api/v1/customer/register`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ displayName: "", email: "bad", password: "short" }) });
    assert.equal(invalid.status, 400);

    const logout = await fetch(`${base}/api/v1/customer/logout`, { method: "POST", headers: { origin, cookie, "x-csrf-token": data.csrfToken } });
    assert.equal(logout.status, 200);
    assert.equal(fake.sessions.get(hash)?.revoked, true);
    const unauthorized = await fetch(`${base}/api/v1/customer/me`, { headers: { cookie } });
    assert.equal(unauthorized.status, 401);

    const login = await fetch(`${base}/api/v1/customer/login`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email: "TEST@example.test", password: "a sufficiently long password" }) });
    assert.equal(login.status, 200);
    const loginData = (await login.json()).data;
    const loginCookie = login.headers.get("set-cookie")!.split(";", 1)[0];
    const accountUpdate = await fetch(`${base}/api/v1/customer/account`, { method: "PATCH", headers: { origin, cookie: loginCookie, "content-type": "application/json", "x-csrf-token": loginData.csrfToken }, body: JSON.stringify({ displayName: "Updated Customer" }) });
    assert.equal(accountUpdate.status, 200);
    assert.equal((await accountUpdate.json()).data.displayName, "Updated Customer");
    const accountUpdateWithoutCsrf = await fetch(`${base}/api/v1/customer/account`, { method: "PATCH", headers: { origin, cookie: loginCookie, "content-type": "application/json" }, body: JSON.stringify({ displayName: "Unverified" }) });
    assert.equal(accountUpdateWithoutCsrf.status, 403);
    const deniedWebsiteMutation = await fetch(`${base}/api/v1/websites/0e8bcedc-32eb-48d0-a8bb-5427c73acc0d/status`, { method: "PATCH", headers: { origin, cookie: loginCookie, "content-type": "application/json", "x-csrf-token": loginData.csrfToken }, body: JSON.stringify({ status: "suspended" }) });
    assert.equal(deniedWebsiteMutation.status, 404, "a customer without a membership cannot mutate a guessed website ID");
    const wrong = await fetch(`${base}/api/v1/customer/login`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email: "test@example.test", password: "an incorrect password value" }) });
    assert.equal(wrong.status, 401);
  });
});

test("customer registration is rate limited before account creation", async () => {
  const fake = makeApp(true);
  await withServer(fake.app, async (base) => {
    const response = await fetch(`${base}/api/v1/customer/register`, { method: "POST", headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ displayName: "Customer", email: "limited@example.test", password: "a sufficiently long password" }) });
    assert.equal(response.status, 429);
    assert.equal(fake.users.size, 0);
  });
});
