import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { env } from "../config/env.js";
import { withTransaction } from "../database/transaction.js";
import { PostgresLoginAttemptLimiter } from "./loginRateLimiter.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "./postgresTestTarget.js";
import { createAdminSession, resolveAdminSession, revokeAdminSession } from "./sessionService.js";

const safeIsolatedTarget = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

function createTestPool(): Pool {
  const pool = createIsolatedPostgresTestPool(
    env.DATABASE_URL,
    env.DATABASE_TARGET_CLASS,
    (config) => new Pool(config),
  );
  if (!pool) throw new Error("The configured PostgreSQL test target is not the approved isolated target.");
  return pool;
}

test("isolated PostgreSQL sessions persist, rotate, expire, revoke and follow account status", {
  skip: !safeIsolatedTarget ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createTestPool();
  const userId = randomUUID();
  const email = `auth-test-${userId}@example.test`;
  const getPool = () => pool;

  try {
    await pool.query(
      `INSERT INTO public.users (id, email, password_hash, display_name, platform_role, is_active)
       VALUES ($1, $2, $3, $4, 'admin', true)`,
      [userId, email, "$argon2id$v=19$m=19456,t=2,p=1$test$test", "Temporary Integration Admin"],
    );

    const first = await createAdminSession(userId, getPool);
    assert.equal(Buffer.from(first.secret, "base64url").length, 32);
    const stored = await pool.query<{ secret_hash: string }>(
      "SELECT secret_hash FROM public.user_sessions WHERE id = $1",
      [first.id],
    );
    assert.equal(stored.rows[0]?.secret_hash, first.secretHash);
    assert.notEqual(stored.rows[0]?.secret_hash, first.secret);

    const concurrentLookups = await Promise.all(Array.from({ length: 8 }, () => resolveAdminSession(first.secret, getPool)));
    assert.ok(concurrentLookups.every((session) => session?.id === first.id));

    const rotated = await createAdminSession(userId, getPool, first.secret);
    assert.notEqual(rotated.secret, first.secret);
    assert.equal(await resolveAdminSession(first.secret, getPool), undefined);
    assert.equal((await resolveAdminSession(rotated.secret, getPool))?.id, rotated.id);

    // Use the stored creation instant as a stable base: all SET expressions use
    // the old row values, so expiry remains one second after creation while
    // both timestamps are in the past.
    await pool.query(
      `UPDATE public.user_sessions
       SET expires_at = created_at - interval '1 second',
           created_at = created_at - interval '2 seconds'
       WHERE id = $1`,
      [rotated.id],
    );
    assert.equal(await resolveAdminSession(rotated.secret, getPool), undefined);

    const inactiveSession = await createAdminSession(userId, getPool);
    await pool.query("UPDATE public.users SET is_active = false WHERE id = $1", [userId]);
    assert.equal(await resolveAdminSession(inactiveSession.secret, getPool), undefined);
    await pool.query("UPDATE public.users SET is_active = true, platform_role = 'staff' WHERE id = $1", [userId]);
    assert.equal(await resolveAdminSession(inactiveSession.secret, getPool), undefined);

    await revokeAdminSession(inactiveSession.secret, getPool);
    const revoked = await pool.query<{ revoked_at: Date | null }>(
      "SELECT revoked_at FROM public.user_sessions WHERE id = $1",
      [inactiveSession.id],
    );
    assert.ok(revoked.rows[0]?.revoked_at);
  } finally {
    await pool.query("DELETE FROM public.user_sessions WHERE user_id = $1", [userId]);
    await pool.query("DELETE FROM public.users WHERE id = $1", [userId]);
    await pool.end();
  }
});

test("isolated PostgreSQL transactions roll back test-only user rows", {
  skip: !safeIsolatedTarget ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createTestPool();
  const userId = randomUUID();
  const email = `auth-rollback-${userId}@example.test`;
  const original = new Error("intentional transaction test failure");
  try {
    await assert.rejects(withTransaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO public.users (id, email, password_hash, display_name, platform_role, is_active)
         VALUES ($1, $2, $3, $4, 'admin', true)`,
        [userId, email, "test-only", "Rollback Test"],
      );
      throw original;
    }, () => pool), (error) => error === original);
    const result = await pool.query("SELECT 1 FROM public.users WHERE id = $1", [userId]);
    assert.equal(result.rowCount, 0);
  } finally {
    await pool.query("DELETE FROM public.users WHERE id = $1", [userId]);
    await pool.end();
  }
});

test("isolated PostgreSQL rate limits persist and serialize concurrent attempts", {
  skip: !safeIsolatedTarget ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createTestPool();
  const limiter = new PostgresLoginAttemptLimiter(() => pool);
  const email = `rate-test-${randomUUID()}@example.test`;
  const source = "198.51.100.77";
  let reservationKeys: { accountKey: string; sourceKey: string } | undefined;
  try {
    const decisions = await Promise.all(Array.from({ length: 12 }, () => limiter.reserve(email, source)));
    const accepted = decisions.filter((decision) => decision.allowed);
    assert.equal(accepted.length, 5);
    reservationKeys = accepted[0]?.reservation;
    assert.ok(reservationKeys);
    assert.equal(decisions.filter((decision) => !decision.allowed).length, 7);
  } finally {
    if (reservationKeys) {
      await pool.query(
        "DELETE FROM public.auth_login_attempts WHERE account_key = $1 AND source_key = $2",
        [reservationKeys.accountKey, reservationKeys.sourceKey],
      );
    }
    await pool.end();
  }
});
