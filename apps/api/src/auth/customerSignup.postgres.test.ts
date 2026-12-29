import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool, type QueryResult, type QueryResultRow } from "pg";
import { env } from "../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { withRollbackTestTransaction } from "../subscriptions/postgresTestTransaction.js";
import { authenticateCustomer, registerCustomer } from "./customerAuthentication.js";
import { signInWithGoogle } from "./googleOAuth.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "./postgresTestTarget.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

// New customers get their account subscription from a database trigger, which mocked pools never run.
test("isolated PostgreSQL creates customers by email and by Google, each with one account subscription", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  try {
    const client = await pool.connect();
    await withRollbackTestTransaction(client, async () => {
      const transactionClient: DatabaseClient = {
        async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
          if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim().toUpperCase())) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          return client.query<Row>(sql, values as never);
        },
        release() {},
      };
      const transactionPool: ManagedDatabasePool = { async connect() { return transactionClient; }, async end() {} };
      const getPool = () => transactionPool;
      const suffix = randomUUID();

      const credentials = { email: `signup-${suffix}@example.test`, password: `Test-only-${suffix}` };
      const registered = await registerCustomer({ ...credentials, displayName: "Signup Test" }, getPool);
      const signedIn = await authenticateCustomer(credentials, getPool);
      assert.equal(signedIn.authenticated, true);

      const google = await signInWithGoogle({ subject: `subject-${suffix}`, email: `google-${suffix}@example.test`, emailVerified: true, name: "Google Test" }, getPool);
      assert.ok(google.ok && google.created);

      for (const customerId of [registered.id, google.customer.id]) {
        const subscriptions = await client.query("SELECT website_id,legacy_website_cutoff_at FROM public.customer_subscriptions WHERE customer_id=$1", [customerId]);
        assert.deepEqual(subscriptions.rows, [{ website_id: null, legacy_website_cutoff_at: null }]);
      }
    });
  } finally {
    await pool.end();
  }
});
