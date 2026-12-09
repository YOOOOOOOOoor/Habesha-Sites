import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createIsolatedPostgresTestPool } from "../auth/postgresTestTarget.js";

const target = {
  host: "127.0.0.1",
  port: "55432",
  database: "habesha_sites_cash_idempotency_test_20261124",
  user: "habesha_migration_test",
  targetClass: "test",
} as const;

function connectionForInheritedEnvironment() {
  const expected: Record<string, string> = {
    PGHOST: target.host,
    PGPORT: target.port,
    PGDATABASE: target.database,
    PGUSER: target.user,
    DATABASE_TARGET_CLASS: target.targetClass,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (process.env[key] !== value) throw new Error(`Cash idempotency PostgreSQL test refused: ${key} does not match the exact authorized target.`);
  }
  const password = process.env.PGPASSWORD;
  if (!password) throw new Error("Cash idempotency PostgreSQL test refused: PGPASSWORD is unavailable in the test process.");

  // Set only in this process. This prevents env.ts from loading a development
  // DATABASE_URL from .env when paymentService imports its database modules.
  const url = new URL(`postgresql://${encodeURIComponent(target.user)}@${target.host}:${target.port}/${target.database}`);
  url.password = password;
  process.env.DATABASE_URL = url.toString();
  process.env.DATABASE_TARGET_CLASS = target.targetClass;
  return url.toString();
}

type OperationCounts = {
  request_count: number;
  cash_count: number;
  price_snapshot_count: number;
  period_count: number;
};

async function operationCounts(pool: Pool, key: string): Promise<OperationCounts> {
  const result = await pool.query<OperationCounts>(`SELECT
    (SELECT count(*)::int FROM public.customer_plan_change_requests WHERE id=$1::uuid) AS request_count,
    (SELECT count(*)::int FROM public.admin_cash_payments WHERE plan_change_request_id=$1::uuid) AS cash_count,
    (SELECT count(*)::int FROM public.customer_plan_price_versions version
      JOIN public.admin_cash_payments cash ON cash.id=version.source_cash_payment_id
      WHERE cash.plan_change_request_id=$1::uuid) AS price_snapshot_count,
    (SELECT count(*)::int FROM public.customer_subscription_periods period
      JOIN public.admin_cash_payments cash ON cash.id=period.cash_payment_id
      WHERE cash.plan_change_request_id=$1::uuid) AS period_count`, [key]);
  return result.rows[0]!;
}

function assertNoOperation(counts: OperationCounts) {
  assert.deepEqual(counts, { request_count: 0, cash_count: 0, price_snapshot_count: 0, period_count: 0 });
}

function assertOneOperation(counts: OperationCounts) {
  assert.deepEqual(counts, { request_count: 1, cash_count: 1, price_snapshot_count: 1, period_count: 1 });
}

function wrappedClient(
  client: PoolClient,
  afterQuery?: (sql: string, result: QueryResult<QueryResultRow>) => Promise<void>,
): DatabaseClient {
  return {
    async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
      const result = await client.query<Row>(sql, values as never);
      await afterQuery?.(sql, result as QueryResult<QueryResultRow>);
      return result;
    },
    release(error?: Error | boolean) { client.release(error); },
  };
}

function apiErrorConflict(error: unknown): boolean {
  return Boolean(error && typeof error === "object"
    && "statusCode" in error && (error as { statusCode?: unknown }).statusCode === 409
    && "code" in error && (error as { code?: unknown }).code === "CASH_PAYMENT_IDEMPOTENCY_CONFLICT");
}

test("real PostgreSQL cash-payment idempotency scenarios", async (t) => {
  const connectionString = connectionForInheritedEnvironment();
  const guardedPool = createIsolatedPostgresTestPool(connectionString, process.env.DATABASE_TARGET_CLASS, (config) => new Pool({ ...config, max: 8, connectionTimeoutMillis: 5000 }));
  if (!guardedPool) throw new Error("Cash idempotency PostgreSQL test refused: the existing exact-target guard rejected this configuration.");
  const pool = guardedPool as Pool;

  let adminId: string | undefined;
  let customerId: string | undefined;
  let fixtureCreated = false;
  let primaryFailure: unknown;
  let initialSucceeded = false;
  let timezoneReplaySucceeded = false;
  let rollbackVerified = false;
  const runScenario = (name: string, body: (scenario: TestContext) => Promise<void>) => t.test(name, async (scenario) => {
    try { await body(scenario); }
    catch (error) {
      if (primaryFailure === undefined) primaryFailure = error;
      throw error;
    }
  });
  const keys = Object.fromEntries(["initial", "concurrent", "timezone", "paid-at", "rollback", "separate-a", "separate-b"].map((name) => [name, randomUUID()]));
  let runPayment!: (input: CashInput, admin: string, getPool: () => Pick<ManagedDatabasePool, "connect">) => Promise<CashResult>;
  let price: { id: string; amount: string; currency: string } | undefined;
  let initialResult: CashResult | undefined;

  type CashInput = {
    idempotencyKey: string;
    customerId: string;
    planKey: "basic";
    priceId: string;
    amount: number;
    currency: string;
    paidAt?: string;
    note?: string;
    reference?: string;
  };
  type CashResult = { paymentId: string; customerId: string; planKey: string; method: "cash"; amount: number; currency: string; paidAt: string; subscriptionExpiresAt: string | null };

  try {
    // This is the first connection in the test process and it is read-only.
    // No fixture writes happen until every returned identity field is checked.
    const identity = await pool.query<{ database: string; user: string; address: string; port: number; version: string }>(`
      SELECT current_database() AS database,current_user AS user,inet_server_addr()::text AS address,
        inet_server_port() AS port,version()`);
    const actual = identity.rows[0];
    assert.ok(actual, "identity query returned one row");
    assert.equal(actual.database, target.database);
    assert.equal(actual.user, target.user);
    assert.ok(actual.address === target.host || actual.address === `${target.host}/32`, "server address must be IPv4 loopback");
    assert.equal(actual.port, Number(target.port));
    assert.match(actual.version, /^PostgreSQL 17\.6\b/u);

    // Do not use env.DATABASE_URL or the default API pool. The service gets
    // only this guarded pool, built from the exact inherited target above.
    const service = await import("./paymentService.js");
    runPayment = service.recordAdminCashPayment as typeof runPayment;

    const catalog = await pool.query<{ id: string; amount: string; currency: string }>(`SELECT price.id,price.amount::text,price.currency::text
      FROM public.customer_plan_prices price
      JOIN public.customer_plans plan USING(plan_key)
      JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id
        AND version.plan_key=price.plan_key AND version.purchasable
      WHERE price.plan_key='basic' AND price.is_active AND plan.is_active AND plan.is_public
        AND price.billing_period='annual'
      ORDER BY price.created_at,price.id LIMIT 1`);
    price = catalog.rows[0];
    assert.ok(price, "a configured active purchasable Basic annual price is required");

    adminId = randomUUID();
    customerId = randomUUID();
    const suffix = randomUUID().replaceAll("-", "");
    await pool.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
      VALUES($1,$2,'test-only synthetic hash','Cash Idempotency Test Admin','admin',true)`, [adminId, `cash-idem-admin-${suffix}@example.test`]);
    await pool.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
      VALUES($1,$2,'test-only synthetic hash','Cash Idempotency Test Customer','client',true)`, [customerId, `cash-idem-customer-${suffix}@example.test`]);
    await pool.query("UPDATE public.customer_plan_assignments SET plan_key='free' WHERE user_id=$1", [customerId]);
    fixtureCreated = true;

    const baseInput = (idempotencyKey: string): CashInput => ({
      idempotencyKey, customerId: customerId!, planKey: "basic", priceId: price!.id,
      amount: Number(price!.amount), currency: price!.currency.trim(), note: "Synthetic cash idempotency integration test",
      reference: `synthetic-${idempotencyKey}`,
    });
    const getPool = () => pool;

    await runScenario("1. initial cash payment persists request, cash row, snapshot and period once", async () => {
      const before = await operationCounts(pool, keys.initial!);
      assertNoOperation(before);
      initialResult = await runPayment(baseInput(keys.initial!), adminId! , getPool);
      const after = await operationCounts(pool, keys.initial!);
      assertOneOperation(after);
      assert.equal(initialResult.method, "cash");
      assert.equal(initialResult.customerId, customerId);
      const detail = await pool.query<{ cash_payment_id: string; snapshot_id: string; period_id: string }>(`SELECT cash.id AS cash_payment_id,version.id AS snapshot_id,period.id AS period_id
        FROM public.admin_cash_payments cash
        JOIN public.customer_plan_price_versions version ON version.source_cash_payment_id=cash.id
        JOIN public.customer_subscription_periods period ON period.cash_payment_id=cash.id
        WHERE cash.plan_change_request_id=$1::uuid`, [keys.initial]);
      assert.equal(detail.rowCount, 1);
      assert.equal(detail.rows[0]?.cash_payment_id, initialResult.paymentId);
      assert.ok(detail.rows[0]?.snapshot_id);
      assert.ok(detail.rows[0]?.period_id);
      console.log("cash-idempotency initial counts", JSON.stringify({ before, after, ids: detail.rows[0] }));
      initialSucceeded = true;
    });

    await runScenario("2. identical request replays without duplicate operation records", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires scenario 1 to create and verify the original operation"); return; }
      const before = await operationCounts(pool, keys.initial!);
      assertOneOperation(before);
      const replay = await runPayment(baseInput(keys.initial!), adminId!, getPool);
      const after = await operationCounts(pool, keys.initial!);
      assertOneOperation(after);
      assert.equal(replay.paymentId, initialResult?.paymentId);
      assert.deepEqual(after, before);
    });

    await runScenario("3. concurrent identical calls on independent overlapping PostgreSQL sessions create one operation", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires the initial customer activation from scenario 1"); return; }
      const key = keys.concurrent!;
      assertNoOperation(await operationCounts(pool, key));
      let firstLockAcquired!: () => void;
      let unblockFirst!: () => void;
      const firstLocked = new Promise<void>((resolve) => { firstLockAcquired = resolve; });
      const firstMayContinue = new Promise<void>((resolve) => { unblockFirst = resolve; });
      let firstPid: number | undefined;
      let secondPid: number | undefined;
      let observedBlocked: { pid: number; wait_event_type: string; query: string } | undefined;
      const gatePool = (isFirst: boolean) => () => ({
        async connect() {
          const client = await pool.connect();
          try {
            const backend = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
            if (isFirst) firstPid = backend.rows[0]!.pid;
            else secondPid = backend.rows[0]!.pid;
          } catch (error) {
            client.release(error instanceof Error ? error : true);
            throw error;
          }
          return wrappedClient(client, async (sql) => {
            if (isFirst && sql.includes("pg_advisory_xact_lock")) {
              firstLockAcquired();
              await firstMayContinue;
            }
          });
        },
      });
      let firstCall: Promise<CashResult> | undefined;
      let secondCall: Promise<CashResult> | undefined;
      try {
        firstCall = runPayment(baseInput(key), adminId!, gatePool(true));
        let gateTimer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          firstLocked,
          firstCall.then(() => { throw new Error("First concurrent operation completed before reaching the advisory-lock gate."); }),
          new Promise<never>((_resolve, reject) => { gateTimer = setTimeout(() => reject(new Error("Timed out waiting for first operation to acquire its advisory lock.")), 20000); }),
        ]).finally(() => { if (gateTimer) clearTimeout(gateTimer); });
        secondCall = runPayment(baseInput(key), adminId!, gatePool(false));
        const waitDeadline = Date.now() + 20000;
        while (Date.now() < waitDeadline && !observedBlocked) {
          if (secondPid !== undefined) {
            const waiting = await pool.query<{ pid: number; wait_event_type: string; query: string }>(`SELECT pid,wait_event_type,query
              FROM pg_stat_activity WHERE pid=$1 AND wait_event_type='Lock' AND query LIKE '%pg_advisory_xact_lock%'`, [secondPid]);
            observedBlocked = waiting.rows[0];
          }
          if (!observedBlocked) await new Promise((resolve) => setTimeout(resolve, 50));
        }
        assert.ok(firstPid && secondPid && firstPid !== secondPid, "overlapping service calls used different PostgreSQL backend PIDs");
        assert.ok(observedBlocked, "second backend was observed waiting on the idempotency advisory lock while first held it");
      } finally {
        unblockFirst();
      }
      const [first, second] = await Promise.all([firstCall!, secondCall!]);
      assert.equal(first.paymentId, second.paymentId);
      assertOneOperation(await operationCounts(pool, key));
      console.log("cash-idempotency concurrency evidence", JSON.stringify({ firstPid, secondPid, secondWaitEvent: observedBlocked?.wait_event_type, sharedPaymentId: first.paymentId }));
    });

    await runScenario("4. reusing a key with changed payload returns a conflict", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires scenario 1 to create the original idempotency key"); return; }
      const before = await operationCounts(pool, keys.initial!);
      await assert.rejects(runPayment({ ...baseInput(keys.initial!), amount: Number(price!.amount) + 1 }, adminId!, getPool), apiErrorConflict);
      assert.deepEqual(await operationCounts(pool, keys.initial!), before);
    });

    await runScenario("5. equivalent timezone timestamps replay as the same instant", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires the initial customer activation from scenario 1"); return; }
      const key = keys.timezone!;
      assertNoOperation(await operationCounts(pool, key));
      const initial = await runPayment({ ...baseInput(key), paidAt: "2026-10-20T10:00:00.123456+03:00" }, adminId!, getPool);
      const replay = await runPayment({ ...baseInput(key), paidAt: "2026-10-20T07:00:00.123456Z" }, adminId!, getPool);
      assert.equal(replay.paymentId, initial.paymentId);
      assertOneOperation(await operationCounts(pool, key));
      timezoneReplaySucceeded = true;
    });

    await runScenario("6. a one-microsecond timestamp difference conflicts", async (scenario) => {
      if (!timezoneReplaySucceeded) { scenario.skip("requires scenario 5 to create and verify the timestamped operation"); return; }
      const key = keys.timezone!;
      const before = await operationCounts(pool, key);
      await assert.rejects(runPayment({ ...baseInput(key), paidAt: "2026-10-20T07:00:00.123457Z" }, adminId!, getPool), apiErrorConflict);
      assert.deepEqual(await operationCounts(pool, key), before);
    });

    await runScenario("7. explicit paidAt and omitted paidAt are distinct payloads", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires the initial customer activation from scenario 1"); return; }
      const key = keys["paid-at"]!;
      assertNoOperation(await operationCounts(pool, key));
      await runPayment({ ...baseInput(key), paidAt: "2026-10-21T07:00:00.000000Z" }, adminId!, getPool);
      const before = await operationCounts(pool, key);
      await assert.rejects(runPayment(baseInput(key), adminId!, getPool), apiErrorConflict);
      assert.deepEqual(await operationCounts(pool, key), before);
    });

    await runScenario("8. an injected error after cash insertion rolls every operation row back", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires the initial customer activation from scenario 1"); return; }
      const key = keys.rollback!;
      assertNoOperation(await operationCounts(pool, key));
      let injected = false;
      const failAfterCashInsert = () => ({
        async connect() {
          const client = await pool.connect();
          return wrappedClient(client, async (sql) => {
            if (!injected && sql.startsWith("INSERT INTO public.admin_cash_payments")) {
              injected = true;
              throw new Error("synthetic injected failure after cash insert");
            }
          });
        },
      });
      await assert.rejects(runPayment(baseInput(key), adminId!, failAfterCashInsert), /synthetic injected failure after cash insert/u);
      assert.equal(injected, true);
      assertNoOperation(await operationCounts(pool, key));
      rollbackVerified = true;
    });

    await runScenario("9. retrying the same key after rollback succeeds", async (scenario) => {
      if (!rollbackVerified) { scenario.skip("requires scenario 8 to verify a fully rolled-back failure"); return; }
      const key = keys.rollback!;
      assertNoOperation(await operationCounts(pool, key));
      const result = await runPayment(baseInput(key), adminId!, getPool);
      assert.ok(result.paymentId);
      assertOneOperation(await operationCounts(pool, key));
    });

    await runScenario("10. distinct idempotency keys create separate legitimate operations", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires the initial customer activation from scenario 1"); return; }
      const firstKey = keys["separate-a"]!;
      const secondKey = keys["separate-b"]!;
      assertNoOperation(await operationCounts(pool, firstKey));
      assertNoOperation(await operationCounts(pool, secondKey));
      const first = await runPayment(baseInput(firstKey), adminId!, getPool);
      const second = await runPayment(baseInput(secondKey), adminId!, getPool);
      assert.notEqual(first.paymentId, second.paymentId);
      assertOneOperation(await operationCounts(pool, firstKey));
      assertOneOperation(await operationCounts(pool, secondKey));
    });

    await runScenario("11. immutable cash-history trigger rejects update and delete", async (scenario) => {
      if (!initialSucceeded) { scenario.skip("requires scenario 1 to create a cash record for trigger checks"); return; }
      assert.ok(initialResult?.paymentId);
      const client = await pool.connect();
      let transactionStarted = false;
      let scenarioFailure: unknown;
      try {
        await client.query("BEGIN");
        transactionStarted = true;
        await client.query("SAVEPOINT before_immutable_update");
        await assert.rejects(client.query("UPDATE public.admin_cash_payments SET note='mutation attempt' WHERE id=$1", [initialResult.paymentId]),
          (error: unknown) => Boolean(error && typeof error === "object" && "message" in error && /immutable/u.test(String((error as { message: unknown }).message))));
        await client.query("ROLLBACK TO SAVEPOINT before_immutable_update");
        await client.query("SAVEPOINT before_immutable_delete");
        await assert.rejects(client.query("DELETE FROM public.admin_cash_payments WHERE id=$1", [initialResult.paymentId]),
          (error: unknown) => Boolean(error && typeof error === "object" && "message" in error && /immutable/u.test(String((error as { message: unknown }).message))));
        await client.query("ROLLBACK TO SAVEPOINT before_immutable_delete");
        await client.query("ROLLBACK");
        transactionStarted = false;
      } catch (error) {
        scenarioFailure = error;
        throw error;
      } finally {
        let rollbackFailure: unknown;
        try {
          if (transactionStarted) await client.query("ROLLBACK");
        } catch (error) {
          rollbackFailure = error;
        } finally {
          try {
            client.release(rollbackFailure instanceof Error ? rollbackFailure : scenarioFailure instanceof Error ? scenarioFailure : undefined);
          } catch (releaseFailure) {
            if (scenarioFailure || rollbackFailure) console.error("cash-idempotency client release also failed during scenario 11 cleanup");
            else throw releaseFailure;
          }
        }
        if (rollbackFailure) {
          if (scenarioFailure) console.error("cash-idempotency scenario 11 rollback failed; original scenario failure was preserved");
          else throw rollbackFailure;
        }
      }
      assertOneOperation(await operationCounts(pool, keys.initial!));
    });
  } catch (error) {
    primaryFailure = error;
    throw error;
  } finally {
    let finalizationFailure: unknown;
    try {
      if (customerId && adminId) {
        if (!fixtureCreated) {
          await pool.query("DELETE FROM public.customer_plan_assignments WHERE user_id=$1", [customerId]);
          await pool.query("DELETE FROM public.customer_lifecycles WHERE customer_id=$1", [customerId]);
          await pool.query("DELETE FROM public.users WHERE id=ANY($1::uuid[])", [[customerId, adminId]]);
          console.log("cash-idempotency synthetic fixture cleanup completed before any operation was run");
        } else {
          const inventoryResult = await pool.query<{ operation_record_count: number; inventory: Record<string, { count: number; rows: unknown[] }> }>(`WITH counts AS (
            SELECT
              (SELECT count(*)::int FROM public.customer_plan_change_requests WHERE customer_id=$1) AS requests,
              (SELECT count(*)::int FROM public.admin_cash_payments WHERE customer_id=$1) AS cash_payments,
              (SELECT count(*)::int FROM public.customer_plan_price_versions version JOIN public.admin_cash_payments cash ON cash.id=version.source_cash_payment_id WHERE cash.customer_id=$1) AS price_snapshots,
              (SELECT count(*)::int FROM public.customer_subscription_periods WHERE customer_id=$1 AND cash_payment_id IS NOT NULL) AS subscription_periods,
              (SELECT count(*)::int FROM public.admin_cash_payment_audit_events audit JOIN public.admin_cash_payments cash ON cash.id=audit.payment_id WHERE cash.customer_id=$1) AS cash_audit_events,
              (SELECT count(*)::int FROM public.customer_plan_assignment_events WHERE customer_id=$1) AS assignment_events,
              (SELECT count(*)::int FROM public.customer_subscription_events WHERE customer_id=$1) AS subscription_events,
              (SELECT count(*)::int FROM public.customer_subscription_event_period_links link JOIN public.customer_subscription_events event ON event.id=link.event_id WHERE event.customer_id=$1) AS event_period_links,
              (SELECT count(*)::int FROM public.customer_notifications WHERE user_id=$1) AS notifications,
              (SELECT count(*)::int FROM public.customer_subscriptions WHERE customer_id=$1) AS customer_subscriptions,
              (SELECT count(*)::int FROM public.customer_plan_assignments WHERE user_id=$1) AS customer_plan_assignments,
              (SELECT count(*)::int FROM public.customer_lifecycles WHERE customer_id=$1) AS customer_lifecycles,
              (SELECT count(*)::int FROM public.users WHERE id=ANY($2::uuid[])) AS synthetic_users
          )
          SELECT requests+cash_payments+price_snapshots+subscription_periods+cash_audit_events+assignment_events+
                 subscription_events+event_period_links+notifications+customer_subscriptions AS operation_record_count,
            jsonb_build_object(
              'plan_change_requests',jsonb_build_object('count',requests,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'requested_plan_key',requested_plan_key,'status',status)),'[]'::jsonb) FROM public.customer_plan_change_requests WHERE customer_id=$1)),
              'cash_payments',jsonb_build_object('count',cash_payments,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'plan_change_request_id',plan_change_request_id)),'[]'::jsonb) FROM public.admin_cash_payments WHERE customer_id=$1)),
              'price_snapshots',jsonb_build_object('count',price_snapshots,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',version.id,'source_cash_payment_id',version.source_cash_payment_id)),'[]'::jsonb) FROM public.customer_plan_price_versions version JOIN public.admin_cash_payments cash ON cash.id=version.source_cash_payment_id WHERE cash.customer_id=$1)),
              'subscription_periods',jsonb_build_object('count',subscription_periods,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'cash_payment_id',cash_payment_id)),'[]'::jsonb) FROM public.customer_subscription_periods WHERE customer_id=$1 AND cash_payment_id IS NOT NULL)),
              'cash_audit_events',jsonb_build_object('count',cash_audit_events,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',audit.id,'payment_id',audit.payment_id)),'[]'::jsonb) FROM public.admin_cash_payment_audit_events audit JOIN public.admin_cash_payments cash ON cash.id=audit.payment_id WHERE cash.customer_id=$1)),
              'assignment_events',jsonb_build_object('count',assignment_events,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'request_id',request_id)),'[]'::jsonb) FROM public.customer_plan_assignment_events WHERE customer_id=$1)),
              'subscription_events',jsonb_build_object('count',subscription_events,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'cash_payment_id',cash_payment_id)),'[]'::jsonb) FROM public.customer_subscription_events WHERE customer_id=$1)),
              'event_period_links',jsonb_build_object('count',event_period_links,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('event_id',link.event_id,'period_id',link.period_id)),'[]'::jsonb) FROM public.customer_subscription_event_period_links link JOIN public.customer_subscription_events event ON event.id=link.event_id WHERE event.customer_id=$1)),
              'notifications',jsonb_build_object('count',notifications,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'user_id',user_id,'notification_type',notification_type)),'[]'::jsonb) FROM public.customer_notifications WHERE user_id=$1)),
              'customer_subscriptions',jsonb_build_object('count',customer_subscriptions,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'customer_id',customer_id,'plan_key',plan_key,'status',status)),'[]'::jsonb) FROM public.customer_subscriptions WHERE customer_id=$1)),
              'customer_plan_assignments',jsonb_build_object('count',customer_plan_assignments,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',user_id,'plan_key',plan_key)),'[]'::jsonb) FROM public.customer_plan_assignments WHERE user_id=$1)),
              'customer_lifecycles',jsonb_build_object('count',customer_lifecycles,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('customer_id',customer_id,'subscription_state',subscription_state)),'[]'::jsonb) FROM public.customer_lifecycles WHERE customer_id=$1)),
              'synthetic_users',jsonb_build_object('count',synthetic_users,'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'platform_role',platform_role)),'[]'::jsonb) FROM public.users WHERE id=ANY($2::uuid[])))
            ) AS inventory
          FROM counts`, [customerId, [customerId, adminId]]);
          const inventory = inventoryResult.rows[0]!;
          if (inventory.operation_record_count > 0) {
            console.log("cash-idempotency synthetic records retained; immutable cash history was not altered", JSON.stringify({ adminId, customerId, ...inventory }));
          } else {
            await pool.query("DELETE FROM public.customer_plan_assignments WHERE user_id=$1", [customerId]);
            await pool.query("DELETE FROM public.customer_lifecycles WHERE customer_id=$1", [customerId]);
            await pool.query("DELETE FROM public.users WHERE id=ANY($1::uuid[])", [[customerId, adminId]]);
            console.log("cash-idempotency synthetic fixture cleanup completed; no operation records were retained");
          }
        }
      }
    } catch (error) {
      finalizationFailure = error;
      console.error("cash-idempotency final inventory or safe fixture cleanup failed; pool closure will still be attempted");
    } finally {
      try {
        await pool.end();
      } catch (error) {
        if (!finalizationFailure) finalizationFailure = error;
        else console.error("cash-idempotency pool closure also failed after finalization error");
      }
    }
    if (finalizationFailure) {
      if (primaryFailure) console.error("cash-idempotency finalization failed; the original test failure was preserved");
      else throw finalizationFailure;
    }
  }
});
