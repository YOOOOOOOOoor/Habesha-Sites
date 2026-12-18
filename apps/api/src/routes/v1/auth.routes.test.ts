import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import type { QueryResult } from "pg";
import { env } from "../../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { LoginAttemptLimiter, LoginAttemptReservation } from "../../auth/loginRateLimiter.js";
import { hashAdminPassword } from "../../auth/passwordHasher.js";
import { createApp } from "../../app.js";

const origin = env.CORS_ORIGIN;
const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const correctPassword = "correct horse battery staple";

interface UserState {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  platform_role: string;
  is_active: boolean;
}

function makeTestDependencies(options: {
  user?: Partial<UserState>;
  blocked?: boolean;
  trustedProxyCidrs?: string[];
  trustedProxyHops?: number;
} = {}) {
  const user: UserState | undefined = options.user === undefined ? {
    id: adminId,
    email: "admin@example.test",
    display_name: "Platform Admin",
    password_hash: "",
    platform_role: "admin",
    is_active: true,
  } : {
    id: adminId,
    email: "admin@example.test",
    display_name: "Platform Admin",
    password_hash: "",
    platform_role: "admin",
    is_active: true,
    ...options.user,
  };
  const sessions = new Map<string, {
    id: string;
    secretHash: string;
    userId: string;
    expiresAt: Date;
    createdAt: Date;
    lastSeenAt: Date;
    revoked: boolean;
  }>();
  const queried: string[] = [];
  const limiterCalls: Array<{ email: string; source: string }> = [];
  let authSelects = 0;
  let reservations = 0;

  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      queried.push(sql);
      if (sql.startsWith("SELECT id, email, display_name, password_hash")) {
        authSelects += 1;
        const requestedEmail = values?.[0];
        return {
          rows: user && requestedEmail === user.email ? [user] : [],
          rowCount: user && requestedEmail === user.email ? 1 : 0,
        } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT id, email, display_name FROM public.users")) {
        if (!user || values?.[0] !== user.id || user.platform_role !== "admin" || !user.is_active) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        }
        return { rows: [{ id: user.id, email: user.email, display_name: user.display_name }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.user_sessions")) {
        const [id, userId, secretHash] = values as [string, string, string];
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + 5 * 24 * 60 * 60 * 1000);
        sessions.set(secretHash, { id, secretHash, userId, expiresAt, createdAt, lastSeenAt: createdAt, revoked: false });
        return { rows: [{ expires_at: expiresAt, created_at: createdAt }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("WITH touched AS")) {
        const stored = sessions.get(String(values?.[0]));
        if (!stored || stored.revoked || stored.expiresAt <= new Date() || !user || !user.is_active || user.platform_role !== "admin") {
          return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        }
        stored.lastSeenAt = new Date();
        return {
          rows: [{
            id: stored.id,
            secret_hash: stored.secretHash,
            expires_at: stored.expiresAt,
            created_at: stored.createdAt,
            last_seen_at: stored.lastSeenAt,
            user_id: user.id,
            email: user.email,
            display_name: user.display_name,
            platform_role: user.platform_role,
            should_touch: false,
          }],
          rowCount: 1,
        } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.user_sessions\n")) {
        const secretHash = sql.includes("WHERE user_id = $1 AND secret_hash = $2")
          ? String(values?.[1])
          : String(values?.[0]);
        const stored = sessions.get(secretHash);
        if (stored) stored.revoked = true;
        return { rows: [], rowCount: stored ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected fake database query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const limiter: LoginAttemptLimiter = {
    async reserve(email, source) {
      limiterCalls.push({ email, source });
      if (options.blocked) return { allowed: false };
      reservations += 1;
      return {
        allowed: true,
        reservation: { id: String(reservations), accountKey: "a".repeat(64), sourceKey: "b".repeat(64) },
      };
    },
    async clearAfterSuccess(_reservation: LoginAttemptReservation) {},
  };
  const app = createApp({
    databasePoolProvider: () => pool,
    loginAttemptLimiter: limiter,
    trustedProxyCidrs: options.trustedProxyCidrs,
    trustedProxyHops: options.trustedProxyHops,
  });
  return { app, sessions, queried, limiterCalls, getAuthSelects: () => authSelects };
}

async function withServer(app: Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function login(baseUrl: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("HTTP login issues an HttpOnly cookie; me returns safe identity and a session-bound CSRF token; logout revokes", async () => {
  const passwordHash = await hashAdminPassword(correctPassword);
  const deps = makeTestDependencies({ user: { password_hash: passwordHash } });
  await withServer(deps.app, async (baseUrl) => {
    const response = await login(baseUrl, { email: " ADMIN@EXAMPLE.TEST ", password: correctPassword });
    assert.equal(response.status, 200, JSON.stringify(deps.queried));
    const body = await response.json();
    assert.equal(body.success, true);
    assert.equal(body.data.admin.id, adminId);
    assert.equal(body.data.admin.platformRole, "admin");
    assert.equal("password_hash" in body.data.admin, false);
    assert.match(body.data.csrfToken, /^[A-Za-z0-9_-]{43}$/u);

    const setCookie = response.headers.get("set-cookie");
    assert.ok(setCookie);
    assert.match(setCookie, /^habesha_session=[A-Za-z0-9_-]{43};/u);
    assert.match(setCookie, /HttpOnly/u);
    assert.match(setCookie, /SameSite=Lax/u);
    assert.match(setCookie, /Path=\//u);
    const maxAge = Number(setCookie.match(/Max-Age=(\d+)/u)?.[1]);
    assert.ok(maxAge > 259190 && maxAge <= 259200, "initial admin cookie reflects a three-day idle deadline");
    assert.doesNotMatch(setCookie, /; Secure/u, "test/development HTTP cookie is not marked Secure");
    const secret = setCookie.slice("habesha_session=".length).split(";", 1)[0];
    const secretHash = createHash("sha256").update(secret).digest("hex");
    assert.equal(deps.sessions.has(secretHash), true);
    assert.equal(deps.sessions.has(secret), false);

    const me = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { cookie: `habesha_session=${secret}` } });
    assert.equal(me.status, 200);
    const meBody = await me.json();
    assert.equal(meBody.data.admin.email, "admin@example.test");
    assert.equal(meBody.data.csrfToken, body.data.csrfToken);
    assert.match(me.headers.get("set-cookie") ?? "", /Max-Age=\d+/u, "authenticated admin activity refreshes the cookie");

    const rotatedResponse = await login(baseUrl, { email: "admin@example.test", password: correctPassword }, {
      cookie: `habesha_session=${secret}`,
    });
    assert.equal(rotatedResponse.status, 200);
    const rotatedBody = await rotatedResponse.json();
    const rotatedCookie = rotatedResponse.headers.get("set-cookie") ?? "";
    const rotatedSecret = rotatedCookie.slice("habesha_session=".length).split(";", 1)[0];
    assert.notEqual(rotatedSecret, secret);
    assert.equal(deps.sessions.get(secretHash)?.revoked, true);

    const logout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { origin, cookie: `habesha_session=${rotatedSecret}`, "x-csrf-token": rotatedBody.data.csrfToken },
    });
    assert.equal(logout.status, 200);
    assert.deepEqual(await logout.json(), { success: true, data: { loggedOut: true } });
    assert.match(logout.headers.get("set-cookie") ?? "", /habesha_session=;[\s\S]*Max-Age=0/u);
    const rotatedHash = createHash("sha256").update(rotatedSecret).digest("hex");
    assert.equal(deps.sessions.get(rotatedHash)?.revoked, true);

    const afterLogout = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { cookie: `habesha_session=${rotatedSecret}` } });
    assert.equal(afterLogout.status, 401);
  });
});

test("unknown, wrong-password, inactive and non-admin HTTP logins share one generic failure", async () => {
  const passwordHash = await hashAdminPassword(correctPassword);
  const scenarios = [
    { name: "unknown", user: undefined, email: "unknown@example.test", password: correctPassword },
    { name: "wrong password", user: { password_hash: passwordHash }, email: "admin@example.test", password: "wrong password value" },
    { name: "inactive", user: { password_hash: passwordHash, is_active: false }, email: "admin@example.test", password: correctPassword },
    { name: "non-admin", user: { password_hash: passwordHash, platform_role: "staff" }, email: "admin@example.test", password: correctPassword },
  ];
  const responses: Array<{ status: number; body: unknown }> = [];
  for (const scenario of scenarios) {
    const deps = makeTestDependencies({ user: scenario.user });
    await withServer(deps.app, async (baseUrl) => {
      const response = await login(baseUrl, { email: scenario.email, password: scenario.password });
      responses.push({ status: response.status, body: await response.json() });
    });
  }
  for (const response of responses) {
    assert.equal(response.status, 401);
    assert.deepEqual(response.body, {
      success: false,
      message: "Email or password is incorrect.",
      code: "INVALID_CREDENTIALS",
      requestId: (response.body as { requestId?: string }).requestId,
    });
    assert.ok((response.body as { requestId?: string }).requestId);
  }
});

test("rate limiting runs before password verification and does not disclose account state", async () => {
  const deps = makeTestDependencies({ blocked: true });
  await withServer(deps.app, async (baseUrl) => {
    const response = await login(baseUrl, { email: "admin@example.test", password: correctPassword });
    const body = await response.json();
    assert.equal(response.status, 429);
    assert.equal(body.code, "LOGIN_RATE_LIMITED");
    assert.equal(response.headers.get("retry-after"), "900");
    assert.equal(deps.getAuthSelects(), 0);
  });
});

test("login rejects untrusted origin, accepts same-origin Referer fallback, and rejects logout without CSRF", async () => {
  const passwordHash = await hashAdminPassword(correctPassword);
  const deps = makeTestDependencies({ user: { password_hash: passwordHash } });
  await withServer(deps.app, async (baseUrl) => {
    const rejected = await login(baseUrl, { email: "admin@example.test", password: correctPassword }, { origin: "https://attacker.example" });
    assert.equal(rejected.status, 403);
    assert.equal(deps.limiterCalls.length, 0);

    const fallback = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { referer: `${origin}/admin/login`, "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@example.test", password: correctPassword }),
    });
    assert.equal(fallback.status, 200);
    const secret = (fallback.headers.get("set-cookie") ?? "").slice("habesha_session=".length).split(";", 1)[0];
    const logout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { origin, cookie: `habesha_session=${secret}` },
    });
    assert.equal(logout.status, 403);
    assert.match((await logout.json()).code, /CSRF_REJECTED/u);
    assert.equal(deps.sessions.get(createHash("sha256").update(secret).digest("hex"))?.revoked, false);
  });
});

test("health stays public and invalid sessions are cleared", async () => {
  const deps = makeTestDependencies();
  await withServer(deps.app, async (baseUrl) => {
    const health = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(health.status, 200);
    const me = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { cookie: "habesha_session=invalid" } });
    assert.equal(me.status, 401);
    assert.match(me.headers.get("set-cookie") ?? "", /Max-Age=0/u);
  });
});

test("client-supplied role cannot authorize an unsafe API request", async () => {
  const deps = makeTestDependencies();
  await withServer(deps.app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/admin/example`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ userId: adminId, platformRole: "admin" }),
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, "UNAUTHENTICATED");
  });
});

test("untrusted forwarded IP is ignored and configured proxy CIDRs or hop counts are honored", async () => {
  for (const scenario of [
    { trusted: [], hops: undefined, expected: "127.0.0.1" },
    { trusted: ["127.0.0.1"], hops: undefined, expected: "198.51.100.24" },
    { trusted: undefined, hops: 1, expected: "198.51.100.24" },
  ]) {
    const deps = makeTestDependencies({ blocked: true, trustedProxyCidrs: scenario.trusted, trustedProxyHops: scenario.hops });
    await withServer(deps.app, async (baseUrl) => {
      await login(baseUrl, { email: "admin@example.test", password: correctPassword }, { "x-forwarded-for": "198.51.100.24" });
      assert.equal(deps.limiterCalls[0]?.source, scenario.expected);
    });
  }
});
