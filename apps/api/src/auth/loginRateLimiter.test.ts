import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { PostgresLoginAttemptLimiter } from "./loginRateLimiter.js";

function poolFor(options: { sourceCount?: number; pairCount?: number } = {}) {
  const events: string[] = [];
  const params: unknown[][] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      events.push(sql);
      if (values) params.push(values);
      if (sql.startsWith("SELECT\n           count(*)")) {
        return {
          rows: [{ source_count: options.sourceCount ?? 0, pair_count: options.pairCount ?? 0 }],
          rowCount: 1,
        } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.auth_login_attempts")) {
        return { rows: [{ id: 47 }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { pool, events, params };
}

test("reserves a database-backed attempt under a per-source advisory lock", async () => {
  const fake = poolFor();
  const limiter = new PostgresLoginAttemptLimiter(() => fake.pool);
  const result = await limiter.reserve("  ADMIN@EXAMPLE.TEST ", "127.0.0.1");

  assert.equal(result.allowed, true);
  assert.equal(result.reservation?.id, "47");
  assert.deepEqual(fake.events.slice(0, 4).map((sql) => sql.split("\n")[0]), [
    "BEGIN",
    "SELECT pg_advisory_xact_lock(7182301, hashtext($1))",
    "DELETE FROM public.auth_login_attempts WHERE attempted_at < clock_timestamp() - interval '24 hours'",
    "SELECT",
  ]);
  const keys = fake.params[0];
  assert.equal(keys.length, 1);
  assert.equal(typeof keys[0], "string");
  assert.equal(String(keys[0]).length, 64);
  assert.equal(JSON.stringify(fake.params).includes("ADMIN@EXAMPLE.TEST"), false);
  assert.equal(JSON.stringify(fake.params).includes("127.0.0.1"), false);
  assert.match(fake.events[3], /account_key = \$2/u);
  assert.match(fake.events[3], /15 minutes|\$3::int/u);
});

test("normalizes account identifiers before hashing to prevent casing and whitespace bypass", async () => {
  const first = poolFor();
  const second = poolFor();
  await new PostgresLoginAttemptLimiter(() => first.pool).reserve("admin@example.test", "127.0.0.1");
  await new PostgresLoginAttemptLimiter(() => second.pool).reserve(" ADMIN@EXAMPLE.TEST ", "127.0.0.1");
  assert.deepEqual(first.params[1], second.params[1]);
});

test("blocks the account-source pair or source limit without inserting another attempt", async () => {
  for (const counts of [{ sourceCount: 0, pairCount: 5 }, { sourceCount: 30, pairCount: 0 }]) {
    const fake = poolFor(counts);
    const decision = await new PostgresLoginAttemptLimiter(() => fake.pool).reserve("admin@example.test", "127.0.0.1");
    assert.equal(decision.allowed, false);
    assert.equal(decision.reservation, undefined);
    assert.equal(fake.events.some((sql) => sql.startsWith("INSERT INTO public.auth_login_attempts")), false);
    assert.equal(fake.events.at(-1), "COMMIT");
  }
});

test("successful authentication clears only the normalized account-source pair", async () => {
  const fake = poolFor();
  const limiter = new PostgresLoginAttemptLimiter(() => fake.pool);
  const reservation = await limiter.reserve("admin@example.test", "127.0.0.1");
  assert.ok(reservation.reservation);
  fake.events.length = 0;
  fake.params.length = 0;

  await limiter.clearAfterSuccess(reservation.reservation);
  assert.deepEqual(fake.events, [
    "BEGIN",
    "SELECT pg_advisory_xact_lock(7182301, hashtext($1))",
    "DELETE FROM public.auth_login_attempts WHERE account_key = $1 AND source_key = $2",
    "COMMIT",
  ]);
  assert.deepEqual(fake.params[0], [reservation.reservation.sourceKey]);
  assert.deepEqual(fake.params[1], [reservation.reservation.accountKey, reservation.reservation.sourceKey]);
});
