import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import {
  createAdminSession,
  createCustomerSession,
  createSessionCsrfToken,
  isSessionSecret,
  isValidSessionCsrfToken,
  resolveAdminSession,
  resolveUserSession,
  revokeAdminSession,
  SESSION_ABSOLUTE_LIFETIME_SECONDS,
  SESSION_IDLE_LIFETIME_SECONDS,
  effectiveSessionExpiry,
} from "./sessionService.js";

const admin = {
  id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91",
  email: "admin@example.test",
  display_name: "Platform Admin",
};

function fakePool(onQuery: (sql: string, values?: unknown[]) => unknown) {
  const events: string[] = [];
  const params: unknown[][] = [];
  let releaseError: Error | boolean | undefined;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      events.push(sql);
      if (values) params.push(values);
      return (onQuery(sql, values) ?? { rows: [], rowCount: 0 }) as QueryResult<Row>;
    },
    release(error) { releaseError = error; },
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { pool, events, params, getReleaseError: () => releaseError };
}

test("creates a fresh high-entropy session and stores only its SHA-256 hash", async () => {
  const fake = fakePool((sql) => {
    if (sql.startsWith("SELECT id, email, display_name")) return { rows: [{ ...admin }], rowCount: 1 };
    if (sql.startsWith("INSERT INTO public.user_sessions")) return { rows: [{ expires_at: new Date("2030-01-06T00:00:00Z"), created_at: new Date("2030-01-01T00:00:00Z") }], rowCount: 1 };
    return undefined;
  });
  const session = await createAdminSession(admin.id, () => fake.pool);

  assert.equal(Buffer.from(session.secret, "base64url").length, 32);
  assert.equal(session.secretHash, createHash("sha256").update(session.secret).digest("hex"));
  assert.notEqual(session.secretHash, session.secret);
  assert.equal(fake.events[0], "BEGIN");
  assert.match(fake.events[1], /platform_role = 'admin' AND is_active = true[\s\S]*FOR UPDATE/u);
  assert.match(fake.events[2], /INSERT INTO public.user_sessions/u);
  assert.match(fake.events[2], /expires_at\)[\s\S]*clock_timestamp\(\) \+ \(\$4::int \* interval '1 second'\)/u);
  assert.match(fake.events[2], /RETURNING expires_at, created_at/u, "expiry calculations use the database creation timestamp");
  assert.equal(fake.params[1][2], session.secretHash);
  assert.equal(fake.params[1].includes(session.secret), false);
  assert.equal(fake.params[1][3], SESSION_ABSOLUTE_LIFETIME_SECONDS);
  assert.equal(fake.events.at(-1), "COMMIT");
  assert.equal(session.admin.email, admin.email);
  assert.equal(session.expiresAt.toISOString(), "2030-01-04T00:00:00.000Z");
});

test("does not create a session for a deactivated or non-admin user", async () => {
  const fake = fakePool((sql) => sql.startsWith("SELECT id, email, display_name")
    ? { rows: [], rowCount: 0 }
    : undefined);
  await assert.rejects(createAdminSession(admin.id, () => fake.pool), /Authentication is required/);
  assert.equal(fake.events.some((sql) => sql.startsWith("INSERT INTO public.user_sessions")), false);
  assert.equal(fake.events.at(-1), "ROLLBACK");
});

test("customer session creation accepts only an active client and session resolution preserves the client role", async () => {
  const fake = fakePool((sql) => {
    if (sql.startsWith("SELECT id, email, display_name, created_at")) return { rows: [{ id: admin.id, email: "customer@example.test", display_name: "Customer", created_at: new Date("2026-11-11T00:00:00Z") }], rowCount: 1 };
    if (sql.startsWith("INSERT INTO public.user_sessions")) return { rows: [{ expires_at: new Date("2026-11-22T00:00:00Z"), created_at: new Date("2026-11-17T00:00:00Z") }], rowCount: 1 };
    if (sql.startsWith("WITH touched AS")) return { rows: [{ id: "ec26434e-5807-4ab7-83cb-1fcc6e2c2b65", secret_hash: createHash("sha256").update(Buffer.alloc(32, 9).toString("base64url")).digest("hex"), expires_at: new Date("2026-11-22T00:00:00Z"), created_at: new Date("2026-11-17T00:00:00Z"), last_seen_at: new Date("2026-11-20T00:00:00Z"), user_id: admin.id, email: "customer@example.test", display_name: "Customer", platform_role: "client", account_created_at: new Date("2026-11-11T00:00:00Z") }], rowCount: 1 };
    return undefined;
  });
  const session = await createCustomerSession(admin.id, () => fake.pool);
  assert.equal(session.user.platformRole, "client");
  assert.equal(fake.params[1][3], SESSION_ABSOLUTE_LIFETIME_SECONDS);
  assert.equal(session.expiresAt.toISOString(), "2026-11-20T00:00:00.000Z", "customer cookie starts at the three-day idle deadline");
  assert.match(fake.events[1], /platform_role = 'client' AND is_active = true/u);
  const resolved = await resolveUserSession(Buffer.alloc(32, 9).toString("base64url"), () => fake.pool);
  assert.equal(resolved?.user.platformRole, "client");
  assert.deepEqual(fake.params.at(-1), [createHash("sha256").update(Buffer.alloc(32, 9).toString("base64url")).digest("hex"), SESSION_IDLE_LIFETIME_SECONDS]);
  assert.equal(resolved?.expiresAt.toISOString(), "2026-11-22T00:00:00.000Z", "ongoing activity is capped by the fixed five-day absolute deadline");
  assert.equal(resolved?.user.createdAt, "2026-11-11T00:00:00.000Z");
});

test("session rotation revokes the previous same-user credential before inserting a new one", async () => {
  const oldSecret = Buffer.alloc(32, 8).toString("base64url");
  const fake = fakePool((sql) => {
    if (sql.startsWith("SELECT id, email, display_name")) return { rows: [{ ...admin }], rowCount: 1 };
    if (sql.startsWith("INSERT INTO public.user_sessions")) return { rows: [{ expires_at: new Date(Date.now() + 60_000) }], rowCount: 1 };
    return undefined;
  });
  const session = await createAdminSession(admin.id, () => fake.pool, oldSecret);
  assert.match(fake.events[2], /UPDATE public.user_sessions[\s\S]*WHERE user_id = \$1 AND secret_hash = \$2 AND revoked_at IS NULL/u);
  assert.deepEqual(fake.params[1], [admin.id, createHash("sha256").update(oldSecret).digest("hex")]);
  assert.match(fake.events[3], /INSERT INTO public.user_sessions/u);
  assert.notEqual(session.secret, oldSecret);
});

test("resolves only active admin sessions and refreshes the idle deadline on activity", async () => {
  const secret = Buffer.alloc(32, 9).toString("base64url");
  const fake = fakePool((sql) => sql.startsWith("WITH touched AS")
    ? {
      rows: [{
        id: "ec26434e-5807-4ab7-83cb-1fcc6e2c2b65",
        secret_hash: createHash("sha256").update(secret).digest("hex"),
        expires_at: new Date(Date.now() + 60_000),
        created_at: new Date(Date.now()),
        last_seen_at: new Date(Date.now()),
        user_id: admin.id,
        email: admin.email,
        display_name: admin.display_name,
        platform_role: "admin",
      }],
      rowCount: 1,
    }
    : undefined);
  const session = await resolveAdminSession(secret, () => fake.pool);
  assert.ok(session);
  assert.equal(session.admin.email, admin.email);
  assert.deepEqual(fake.params[0], [
    createHash("sha256").update(secret).digest("hex"),
    SESSION_IDLE_LIFETIME_SECONDS,
  ]);
  assert.match(fake.events[0], /revoked_at IS NULL/u);
  assert.match(fake.events[0], /expires_at > clock_timestamp\(\)/u);
  assert.match(fake.events[0], /COALESCE\(session.last_seen_at, session.created_at\)/u);
  assert.match(fake.events[0], /account.platform_role = 'admin'/u);
  assert.match(fake.events[0], /account.is_active = true/u);
  assert.match(fake.events[0], /UPDATE public.user_sessions AS session SET last_seen_at = clock_timestamp\(\)/u);
  assert.equal(fake.events.length, 1, "activity update and session validation are atomic");
});

test("unknown, expired, revoked, deactivated, and role-changed sessions are rejected", async () => {
  const secret = Buffer.alloc(32, 7).toString("base64url");
  const fake = fakePool(() => ({ rows: [], rowCount: 0 }));
  assert.equal(await resolveAdminSession(secret, () => fake.pool), undefined);
  assert.equal(fake.events.length, 1);
  assert.match(fake.events[0], /session.revoked_at IS NULL[\s\S]*session.expires_at > clock_timestamp\(\)/u);
  assert.match(fake.events[0], /account.platform_role = 'admin'[\s\S]*account.is_active = true/u);
  assert.equal(await resolveAdminSession("invalid", () => fake.pool), undefined);
  assert.equal(fake.events.length, 1, "malformed cookie secret does not query PostgreSQL");
});

test("idle expiration never extends beyond the fixed absolute deadline", () => {
  const created = new Date("2026-01-01T00:00:00.000Z");
  const absolute = new Date(created.getTime() + SESSION_ABSOLUTE_LIFETIME_SECONDS * 1000);
  assert.equal(effectiveSessionExpiry(created, null, absolute).toISOString(), new Date(created.getTime() + SESSION_IDLE_LIFETIME_SECONDS * 1000).toISOString());
  const afterTwoDays = new Date(created.getTime() + 2 * 24 * 60 * 60 * 1000);
  assert.equal(effectiveSessionExpiry(created, afterTwoDays, absolute).toISOString(), new Date(afterTwoDays.getTime() + SESSION_IDLE_LIFETIME_SECONDS * 1000).toISOString());
  const afterFourDays = new Date(created.getTime() + 4 * 24 * 60 * 60 * 1000);
  assert.equal(effectiveSessionExpiry(created, afterFourDays, absolute).toISOString(), absolute.toISOString());
  const afterFiveDays = new Date(created.getTime() + SESSION_ABSOLUTE_LIFETIME_SECONDS * 1000);
  assert.equal(effectiveSessionExpiry(created, afterFiveDays, absolute).toISOString(), absolute.toISOString());
  assert.ok(afterFiveDays.getTime() >= effectiveSessionExpiry(created, afterFiveDays, absolute).getTime(), "regular activity cannot extend beyond five days");
  const noActivityDeadline = effectiveSessionExpiry(created, null, absolute);
  assert.equal(noActivityDeadline.getTime() - created.getTime(), SESSION_IDLE_LIFETIME_SECONDS * 1000);
  const afterThreeDaysIdle = new Date(created.getTime() + SESSION_IDLE_LIFETIME_SECONDS * 1000);
  assert.ok(afterThreeDaysIdle.getTime() >= noActivityDeadline.getTime(), "a session is expired at the three-day idle boundary");
});

test("admin and customer resolution reject expired and revoked records in the database predicate", async () => {
  const secret = Buffer.alloc(32, 6).toString("base64url");
  const fake = fakePool(() => ({ rows: [], rowCount: 0 }));
  assert.equal(await resolveAdminSession(secret, () => fake.pool), undefined);
  assert.match(fake.events[0], /session.revoked_at IS NULL[\s\S]*session.expires_at > clock_timestamp\(\)/u);
  assert.match(fake.events[0], /COALESCE\(session.last_seen_at, session.created_at\) > clock_timestamp\(\) - \(\$2::int/u);
  assert.equal(await resolveUserSession(secret, () => fake.pool), undefined);
});

test("revokes by secret hash without requiring an already-valid session", async () => {
  const secret = Buffer.alloc(32, 4).toString("base64url");
  const fake = fakePool(() => ({ rows: [], rowCount: 0 }));
  await revokeAdminSession(secret, () => fake.pool);
  assert.match(fake.events[0], /SET revoked_at = COALESCE\(revoked_at, clock_timestamp\(\)\)/u);
  assert.deepEqual(fake.params[0], [createHash("sha256").update(secret).digest("hex")]);
  assert.equal(fake.params[0].includes(secret), false);
});

test("CSRF token is session-bound and compared without a plain equality check", () => {
  const session = { id: "ec26434e-5807-4ab7-83cb-1fcc6e2c2b65", secretHash: "a".repeat(64) };
  const token = createSessionCsrfToken(session);
  assert.equal(isValidSessionCsrfToken(session, token), true);
  assert.equal(isValidSessionCsrfToken({ ...session, id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91" }, token), false);
  assert.equal(isValidSessionCsrfToken(session, "invalid"), false);
  assert.equal(isSessionSecret(Buffer.alloc(32, 5).toString("base64url")), true);
  assert.equal(isSessionSecret("too-short"), false);
});
