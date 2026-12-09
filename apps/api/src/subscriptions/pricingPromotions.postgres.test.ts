import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { ApiError } from "../errors/apiError.js";
import { getMigrationStatuses, loadMigrationFiles, type MigrationClient } from "../../../../database/scripts/migrationRunner.js";
import { configureRecurringPlanPrices, createCustomerPlanChangeRequest, listActivePlanPrices } from "./subscriptionService.js";
import { createPaymentRequest, reviewPaymentRequest, savePaymentAccount } from "./paymentService.js";
import { createPlanPromotion, deactivatePlanPromotion, listAdminPromotions } from "./pricingPromotionService.js";
import { withRollbackTestTransaction } from "./postgresTestTransaction.js";

const TARGET = Object.freeze({
  host: "127.0.0.1",
  port: "55432",
  database: "habesha_sites_cash_idempotency_test_20261124",
  user: "habesha_migration_test",
  targetClass: "test",
});

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

function isolatedConnectionString(): string {
  const expected: Record<string, string> = {
    PGHOST: TARGET.host,
    PGPORT: TARGET.port,
    PGDATABASE: TARGET.database,
    PGUSER: TARGET.user,
    DATABASE_TARGET_CLASS: TARGET.targetClass,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (process.env[key] !== value) {
      throw new Error(`Pricing/promotions PostgreSQL test refused: ${key} must match the exact approved isolated target.`);
    }
  }
  const password = process.env.PGPASSWORD;
  if (!password) throw new Error("Pricing/promotions PostgreSQL test refused: PGPASSWORD is unavailable; no connection was attempted.");

  const url = new URL(`postgresql://${encodeURIComponent(TARGET.user)}@${TARGET.host}:${TARGET.port}/${TARGET.database}`);
  url.password = password;
  if (!isolatedPostgresTestPoolConfig(url.toString(), TARGET.targetClass)) {
    throw new Error("Pricing/promotions PostgreSQL test refused: the existing exact-target guard rejected the test database.");
  }
  return url.toString();
}

function transactionPool(client: PoolClient): GetPool {
  const serviceClient: DatabaseClient = {
    async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim().toUpperCase())) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      return client.query<Row>(sql, values as never);
    },
    release() {},
  };
  const managed: ManagedDatabasePool = { async connect() { return serviceClient; }, async end() {} };
  return () => managed;
}

async function rollbackTransaction<T>(pool: Pool, operation: (client: PoolClient, getPool: GetPool) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  return withRollbackTestTransaction(client, () => operation(client, transactionPool(client)));
}

async function createUsers(client: PoolClient, customerCount = 0) {
  const adminId = randomUUID();
  const suffix = randomUUID().replaceAll("-", "");
  await client.query(
    "INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'synthetic-pricing-test-hash','Pricing Test Admin','admin',true)",
    [adminId, `pricing-admin-${suffix}@example.test`],
  );
  const customerIds: string[] = [];
  for (let index = 0; index < customerCount; index += 1) {
    const customerId = randomUUID();
    customerIds.push(customerId);
    await client.query(
      "INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'synthetic-pricing-test-hash',$3,'client',true)",
      [customerId, `pricing-customer-${suffix}-${index}@example.test`, `Pricing Test Customer ${index}`],
    );
    await client.query("INSERT INTO public.customer_plan_assignments(user_id,plan_key) VALUES($1,'free') ON CONFLICT(user_id) DO NOTHING", [customerId]);
  }
  return { adminId, customerIds };
}

function promotionInput(name: string, percentage: number, startsAt: string, endsAt: string, billingPeriod: "monthly" | "annual" | "both" = "monthly") {
  return { name, planKey: "basic" as const, billingPeriod, percentage, startsAt, endsAt, reason: `Synthetic pricing integration ${name}` };
}

function isoDate(value: string): string {
  return new Date(value).toISOString();
}

async function assertApprovedTargetAndMigrations(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const identity = await client.query<{ database: string; user: string; host: string; port: number; version: string }>(
      "SELECT current_database() AS database,current_user AS user,inet_server_addr()::text AS host,inet_server_port() AS port,version()",
    );
    const actual = identity.rows[0];
    assert.ok(actual, "database identity query returned one row");
    assert.equal(actual.database, TARGET.database);
    assert.equal(actual.user, TARGET.user);
    assert.ok(actual.host === TARGET.host || actual.host === `${TARGET.host}/32`);
    assert.equal(actual.port, Number(TARGET.port));
    assert.match(actual.version, /^PostgreSQL 17\.6\b/u);

    const migrationsDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../database/migrations");
    const migrations = await loadMigrationFiles(migrationsDirectory);
    const statuses = await getMigrationStatuses(client as unknown as MigrationClient, migrations);
    for (const status of statuses.filter((entry) => entry.version <= "0051")) {
      assert.equal(status.status, "applied", `migration ${status.version} must be applied with the current checksum before this test; tests never run migrations`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function historicalDigests(client: PoolClient, customerIds: string[]) {
  const payments = await client.query<{ count: number; digest: string }>(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg(to_jsonb(payment)::text,E'\\n' ORDER BY payment.id),'')) AS digest
    FROM public.customer_payment_requests payment WHERE NOT (payment.customer_id=ANY($1::uuid[]))`, [customerIds]);
  const periods = await client.query<{ count: number; digest: string }>(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg(to_jsonb(period)::text,E'\\n' ORDER BY period.id),'')) AS digest
    FROM public.customer_subscription_periods period WHERE NOT (period.customer_id=ANY($1::uuid[]))`, [customerIds]);
  return { payments: payments.rows[0]!, periods: periods.rows[0]! };
}

async function insertReceipt(client: PoolClient, customerId: string): Promise<string> {
  const id = randomUUID();
  await client.query(
    "INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes) VALUES($1,$2,$3,'image/png',1)",
    [id, customerId, `${id}.png`],
  );
  return id;
}

async function waitUntilBackendIsLockBlocked(observer: PoolClient, backendPid: number): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const result = await observer.query<{ wait_event_type: string | null }>(
      "SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1", [backendPid],
    );
    if (result.rows[0]?.wait_event_type === "Lock") return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 20));
  }
  throw new Error("Concurrent promotion test did not observe the second transaction waiting on the plan-row lock.");
}

test("Phase 3 Batch 1 pricing and promotions against isolated PostgreSQL", async (t: TestContext) => {
  const connectionString = isolatedConnectionString();
  const guarded = createIsolatedPostgresTestPool(connectionString, TARGET.targetClass, (config) => new Pool({ ...config, max: 8, connectionTimeoutMillis: 5000 }));
  if (!guarded) throw new Error("Pricing/promotions PostgreSQL test refused: the exact-target guard rejected its connection configuration.");
  const pool = guarded as Pool;
  try {
    await assertApprovedTargetAndMigrations(pool);

    const activeWindowStart = "2000-01-01T00:00:00.000Z";
    const activeWindowEnd = "2099-01-01T00:00:00.000Z";
    const activeWindowConflict = await pool.query<{ conflicts: number }>(`SELECT count(*)::int AS conflicts
      FROM public.customer_plan_promotions
      WHERE plan_key='basic' AND billing_period IN ('monthly','both') AND is_active
        AND starts_at < $2::timestamptz AND ends_at > $1::timestamptz`, [activeWindowStart, activeWindowEnd]);
    assert.equal(activeWindowConflict.rows[0]?.conflicts, 0,
      "a pre-existing promotion overlaps the deterministic Basic monthly integration window; refusing to alter existing promotions");

    await t.test("monthly/yearly configuration persists automatic and manual prices without changing old versions", async () => {
      await rollbackTransaction(pool, async (client, getPool) => {
        const { adminId } = await createUsers(client);
        const automatic = await configureRecurringPlanPrices("basic", {
          yearlyAmount: 3000, monthlyPremium: 250.11, priceActive: true,
          reason: "Synthetic automatic pricing persistence test",
        }, adminId, getPool);
        assert.deepEqual(automatic.prices.map((price) => [price.billingPeriod, price.amount, price.yearlyPriceMode]), [
          ["monthly", 500.11, null], ["annual", 3000, "manual"],
        ]);
        const initialRows = await client.query<{ id: string; billing_period: string; amount: string; yearly_price_mode: string; current_price_version_id: string }>(
          `SELECT id,billing_period,amount::text,yearly_price_mode,current_price_version_id
           FROM public.customer_plan_prices WHERE plan_key='basic' AND currency='ETB' AND is_active ORDER BY billing_period`,
        );
        assert.deepEqual(initialRows.rows.map((row) => [row.billing_period, Number(row.amount), row.yearly_price_mode]), [
          ["annual", 3000, "manual"], ["monthly", 500.11, "manual"],
        ]);
        const versionIds = initialRows.rows.map((row) => row.current_price_version_id);
        const versionBefore = await client.query(
          "SELECT id,source_price_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at,created_at FROM public.customer_plan_price_versions WHERE id=ANY($1::uuid[]) ORDER BY id",
          [versionIds],
        );

        const manual = await configureRecurringPlanPrices("basic", {
          yearlyAmount: 1900.99, monthlyPremium: 210.05, priceActive: true,
          reason: "Synthetic manual yearly override test",
        }, adminId, getPool);
        assert.deepEqual(manual.prices.map((price) => [price.billingPeriod, price.amount, price.yearlyPriceMode]), [
          ["monthly", 368.47, null], ["annual", 1900.99, "manual"],
        ]);

        const recalculated = await configureRecurringPlanPrices("basic", {
          yearlyAmount: 3600, monthlyPremium: 301.17, priceActive: true,
          reason: "Synthetic return to automatic yearly pricing test",
        }, adminId, getPool);
        assert.deepEqual(recalculated.prices.map((price) => [price.billingPeriod, price.amount, price.yearlyPriceMode]), [
          ["monthly", 601.17, null], ["annual", 3600, "manual"],
        ]);
        const versionAfter = await client.query(
          "SELECT id,source_price_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at,created_at FROM public.customer_plan_price_versions WHERE id=ANY($1::uuid[]) ORDER BY id",
          [versionIds],
        );
        assert.deepEqual(versionAfter.rows, versionBefore.rows, "new catalog versions do not rewrite the original immutable price versions");
        const current = await client.query<{ billing_period: string; amount: string; yearly_price_mode: string }>(
          "SELECT billing_period,amount::text,yearly_price_mode FROM public.customer_plan_prices WHERE plan_key='basic' AND currency='ETB' AND is_active ORDER BY billing_period",
        );
        assert.deepEqual(current.rows.map((row) => [row.billing_period, Number(row.amount), row.yearly_price_mode]), [
          ["annual", 3600, "manual"], ["monthly", 601.17, "manual"],
        ]);
      });
    });

    await t.test("promotion persistence, scheduling, expiry, deactivation, and overlap use PostgreSQL state", async () => {
      await rollbackTransaction(pool, async (client, getPool) => {
        const { adminId } = await createUsers(client);
        await configureRecurringPlanPrices("basic", {
          yearlyAmount: 3000, monthlyPremium: 250, priceActive: true,
          reason: "Synthetic promotion lifecycle fixture pricing",
        }, adminId, getPool);
        const active = await createPlanPromotion(promotionInput(`Synthetic active ${randomUUID()}`, 15, activeWindowStart, activeWindowEnd), adminId, getPool);
        const scheduledStart = new Date(Date.now() + 300_000);
        const scheduledEnd = new Date(scheduledStart.getTime() + 60_000);
        const scheduledConflict = await client.query<{ conflicts: number }>(`SELECT count(*)::int AS conflicts
          FROM public.customer_plan_promotions
          WHERE plan_key='basic' AND billing_period IN ('annual','both') AND is_active
            AND starts_at < $2::timestamptz AND ends_at > $1::timestamptz`, [scheduledStart.toISOString(), scheduledEnd.toISOString()]);
        assert.equal(scheduledConflict.rows[0]?.conflicts, 0,
          "a pre-existing annual promotion overlaps the synthetic scheduled window; refusing to alter existing promotions");
        const scheduled = await createPlanPromotion(promotionInput(`Synthetic scheduled ${randomUUID()}`, 20, scheduledStart.toISOString(), scheduledEnd.toISOString(), "annual"), adminId, getPool);
        const expired = await createPlanPromotion(promotionInput(`Synthetic expired ${randomUUID()}`, 10, "1800-01-01T00:00:00.000Z", "1801-01-01T00:00:00.000Z"), adminId, getPool);

        const saved = await client.query<{ name: string; plan_key: string; billing_period: string; percentage: string; is_active: boolean; starts_at: Date; ends_at: Date; reason: string }>(
          "SELECT name,plan_key,billing_period,percentage::text,is_active,starts_at,ends_at,reason FROM public.customer_plan_promotions WHERE id=$1", [active.id],
        );
        assert.deepEqual(saved.rows[0], {
          name: active.name, plan_key: "basic", billing_period: "monthly", percentage: "15.00", is_active: true,
          starts_at: new Date(activeWindowStart), ends_at: new Date(activeWindowEnd), reason: `Synthetic pricing integration ${active.name}`,
        });
        const listed = await listAdminPromotions(getPool, scheduledStart.getTime() - 1);
        assert.equal(listed.promotions.find((item) => item.id === active.id)?.status, "active");
        assert.equal(listed.promotions.find((item) => item.id === scheduled.id)?.status, "scheduled");
        assert.equal(listed.promotions.find((item) => item.id === expired.id)?.status, "expired");
        const publicPrice = (await listActivePlanPrices(getPool)).find((item) => item.planKey === "basic" && item.billingPeriod === "monthly");
        assert.equal(publicPrice?.promotion?.id, active.id);
        assert.equal(publicPrice?.promotion?.percentage, 15);

        const beforeStart = await listAdminPromotions(getPool, scheduledStart.getTime() - 1);
        assert.equal(beforeStart.promotions.find((item) => item.id === scheduled.id)?.status, "scheduled");
        const atStart = await listAdminPromotions(getPool, scheduledStart.getTime());
        assert.equal(atStart.promotions.find((item) => item.id === scheduled.id)?.status, "active");
        const atEnd = await listAdminPromotions(getPool, scheduledEnd.getTime());
        assert.equal(atEnd.promotions.find((item) => item.id === scheduled.id)?.status, "expired");

        const overlapName = `Synthetic overlap rejected ${randomUUID()}`;
        await assert.rejects(
          createPlanPromotion(promotionInput(overlapName, 5, activeWindowStart, activeWindowEnd), adminId, getPool),
          (error: unknown) => error instanceof ApiError && error.code === "PROMOTION_OVERLAP",
        );
        const rejectedInsert = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM public.customer_plan_promotions WHERE name=$1", [overlapName]);
        assert.equal(rejectedInsert.rows[0]?.count, 0, "an overlapping promotion is rejected before it is persisted");

        const deactivated = await deactivatePlanPromotion(active.id, adminId, "Synthetic deactivation integration test", getPool);
        assert.equal(deactivated.status, "deactivated");
        await deactivatePlanPromotion(scheduled.id, adminId, "Synthetic scheduled promotion cleanup in transaction", getPool);
        const storedDeactivation = await client.query<{ is_active: boolean; deactivated_by_user_id: string | null; deactivated_at: Date | null }>(
          "SELECT is_active,deactivated_by_user_id,deactivated_at FROM public.customer_plan_promotions WHERE id=$1", [active.id],
        );
        assert.equal(storedDeactivation.rows[0]?.is_active, false);
        assert.equal(storedDeactivation.rows[0]?.deactivated_by_user_id, adminId);
        assert.ok(storedDeactivation.rows[0]?.deactivated_at);
        const afterDeactivation = (await listActivePlanPrices(getPool)).find((item) => item.planKey === "basic" && item.billingPeriod === "monthly");
        assert.equal(afterDeactivation?.promotion, undefined, "deactivated and expired promotions are not returned for checkout");
      });
    });

    await t.test("checkout persists rounded quote, rejects zero payable, and approval keeps the saved quote", async () => {
      await rollbackTransaction(pool, async (client, getPool) => {
        const { adminId, customerIds } = await createUsers(client, 2);
        const customerId = customerIds[0]!;
        const zeroPriceCustomerId = customerIds[1]!;
        const activeAccounts = await client.query<{ method: "cbe" | "telebirr" }>(
          "SELECT method FROM public.payment_accounts WHERE is_active ORDER BY method",
        );
        let method = activeAccounts.rows[0]?.method;
        if (!method) {
          const fixtureId = randomUUID();
          const temporaryAccount = await savePaymentAccount({
            method: "cbe",
            accountHolder: `Pricing test ${fixtureId}`,
            accountNumber: "0000000000",
            phoneNumber: null,
            instructions: `Temporary test-only payment instructions ${fixtureId}`,
            isActive: true,
            reason: `Temporary payment-method fixture ${fixtureId}`,
          }, adminId, getPool);
          method = temporaryAccount.method;
        }
        const beforeHistory = await historicalDigests(client, customerIds);
        await configureRecurringPlanPrices("basic", {
          yearlyAmount: 120, monthlyPremium: 0.01, priceActive: true,
          reason: "Synthetic payment quote fixture pricing",
        }, adminId, getPool);
        const oldMonthly = await client.query<{ id: string; current_price_version_id: string }>(
          "SELECT id,current_price_version_id FROM public.customer_plan_prices WHERE plan_key='basic' AND currency='ETB' AND billing_period='monthly' AND is_active",
        );
        assert.ok(oldMonthly.rows[0]);
        const oldVersionId = oldMonthly.rows[0]!.current_price_version_id;
        const firstRequest = await createCustomerPlanChangeRequest(customerId, "basic", "Synthetic pricing checkout", getPool);
        const firstReceipt = await insertReceipt(client, customerId);
        const promotion = await createPlanPromotion(
          promotionInput(`Synthetic checkout offer ${randomUUID()}`, 33.33, activeWindowStart, activeWindowEnd), adminId, getPool,
        );
        const submitted = await createPaymentRequest({
          planChangeRequestId: firstRequest.id, priceId: oldMonthly.rows[0]!.id, method,
          transactionReference: `PROMO-${randomUUID()}`, receiptId: firstReceipt,
        }, customerId, getPool);
        assert.equal(submitted.amount, 6.67);
        assert.deepEqual(submitted.pricingSnapshot, {
          priceVersionId: oldVersionId,
          originalAmount: 10.01,
          discountAmount: 3.34,
          finalAmount: 6.67,
          promotion: {
            id: promotion.id, name: promotion.name, percentage: 33.33,
            startsAt: isoDate(activeWindowStart), endsAt: isoDate(activeWindowEnd),
          },
        });
        const savedPayment = await client.query<{ amount: string; price_version_id: string; pricing_snapshot: Record<string, unknown> }>(
          "SELECT amount::text,price_version_id,pricing_snapshot FROM public.customer_payment_requests WHERE id=$1", [submitted.id],
        );
        assert.equal(Number(savedPayment.rows[0]?.amount), 6.67);
        assert.equal(savedPayment.rows[0]?.price_version_id, oldVersionId);
        assert.deepEqual(savedPayment.rows[0]?.pricing_snapshot, submitted.pricingSnapshot);

        await configureRecurringPlanPrices("basic", {
          yearlyAmount: 1200, monthlyPremium: 0, priceActive: true,
          reason: "Synthetic post-submission price change",
        }, adminId, getPool);
        await deactivatePlanPromotion(promotion.id, adminId, "Synthetic post-submission promotion deactivation", getPool);
        const savedPriceVersion = await client.query<{ id: string; amount: string; billing_period: string; purchasable: boolean }>(
          "SELECT id,amount::text,billing_period,purchasable FROM public.customer_plan_price_versions WHERE id=$1", [oldVersionId],
        );
        assert.deepEqual(savedPriceVersion.rows[0], { id: oldVersionId, amount: "10.01", billing_period: "monthly", purchasable: true });
        const quoteAfterChange = await client.query<{ pricing_snapshot: Record<string, unknown>; amount: string }>(
          "SELECT pricing_snapshot,amount::text FROM public.customer_payment_requests WHERE id=$1", [submitted.id],
        );
        assert.deepEqual(quoteAfterChange.rows[0]?.pricing_snapshot, submitted.pricingSnapshot);
        assert.equal(Number(quoteAfterChange.rows[0]?.amount), 6.67);

        const approved = await reviewPaymentRequest(submitted.id, adminId, "approve", "Synthetic saved quote approval", getPool);
        assert.equal(approved.status, "approved");
        assert.equal(approved.amount, 6.67);
        assert.deepEqual(approved.pricingSnapshot, submitted.pricingSnapshot);
        const savedPeriod = await client.query<{ price_version_id: string; billing_period: string; configuration_version_id: string | null; benefit_snapshot: unknown }>(
          "SELECT price_version_id,billing_period,configuration_version_id,benefit_snapshot FROM public.customer_subscription_periods WHERE payment_request_id=$1", [submitted.id],
        );
        assert.equal(savedPeriod.rows[0]?.price_version_id, oldVersionId);
        assert.equal(savedPeriod.rows[0]?.billing_period, "monthly");
        assert.ok(savedPeriod.rows[0]?.configuration_version_id);
        assert.ok(savedPeriod.rows[0]?.benefit_snapshot);

        const zeroRequest = await createCustomerPlanChangeRequest(zeroPriceCustomerId, "basic", "Synthetic zero-price promotion test", getPool);
        const zeroReceipt = await insertReceipt(client, zeroPriceCustomerId);
        const fullDiscount = await createPlanPromotion(
          promotionInput(`Synthetic full discount ${randomUUID()}`, 100, activeWindowStart, activeWindowEnd), adminId, getPool,
        );
        assert.equal(fullDiscount.percentage, 100, "100 percent promotions remain configurable");
        await assert.rejects(
          createPaymentRequest({
            planChangeRequestId: zeroRequest.id,
            priceId: (await client.query<{ id: string }>("SELECT id FROM public.customer_plan_prices WHERE plan_key='basic' AND billing_period='monthly' AND is_active" )).rows[0]!.id,
            method, transactionReference: `FULL-${randomUUID()}`, receiptId: zeroReceipt,
          }, zeroPriceCustomerId, getPool),
          (error: unknown) => error instanceof ApiError && error.code === "PROMOTION_FINAL_PRICE_INVALID",
        );
        const zeroPayments = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM public.customer_payment_requests WHERE plan_change_request_id=$1", [zeroRequest.id]);
        assert.equal(zeroPayments.rows[0]?.count, 0, "zero-payable checkout creates no invalid payment row");

        const afterHistory = await historicalDigests(client, customerIds);
        assert.deepEqual(afterHistory, beforeHistory, "pricing/payment work leaves pre-existing payment and subscription-period records unchanged");
      });
    });

    await t.test("concurrent overlapping creation serializes on the plan row", async () => {
      const admin = await pool.query<{ id: string }>("SELECT id FROM public.users WHERE platform_role='admin' AND is_active ORDER BY id LIMIT 1");
      assert.ok(admin.rows[0], "an existing admin is required for this isolated concurrency test; no user rows are modified");
      const suffix = randomUUID();
      const seconds = Number.parseInt(suffix.replaceAll("-", "").slice(0, 8), 16) % (45 * 365 * 24 * 60 * 60);
      const startsAt = new Date(Date.UTC(1900, 0, 1) + seconds * 1000).toISOString();
      const endsAt = new Date(Date.parse(startsAt) + 60 * 60 * 1000).toISOString();
      const conflict = await pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM public.customer_plan_promotions
        WHERE plan_key='basic' AND is_active AND starts_at < $2::timestamptz AND ends_at > $1::timestamptz`, [startsAt, endsAt]);
      assert.equal(conflict.rows[0]?.count, 0, "the generated historical integration window must not overlap existing promotions");

      const first = await pool.connect();
      const second = await pool.connect();
      const observer = await pool.connect();
      let firstStarted = false;
      let secondStarted = false;
      let firstCommitted = false;
      let secondOutcome: Promise<{ ok: true } | { ok: false; error: unknown }> | undefined;
      const firstName = `Synthetic concurrent winner ${suffix}`;
      try {
        const identities = await Promise.all([first, second].map((client) => client.query<{ database: string; role: string }>(
          "SELECT current_database() AS database,current_user AS role",
        )));
        for (const identity of identities) {
          assert.equal(identity.rows[0]?.database, TARGET.database);
          assert.equal(identity.rows[0]?.role, TARGET.user);
        }
        await first.query("BEGIN"); firstStarted = true;
        await second.query("BEGIN"); secondStarted = true;
        await createPlanPromotion(promotionInput(firstName, 12, startsAt, endsAt), admin.rows[0]!.id, transactionPool(first));
        const secondPid = await second.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
        secondOutcome = createPlanPromotion(promotionInput(`Synthetic concurrent contender ${suffix}`, 18, startsAt, endsAt), admin.rows[0]!.id, transactionPool(second))
          .then(() => ({ ok: true as const }), (error: unknown) => ({ ok: false as const, error }));
        await waitUntilBackendIsLockBlocked(observer, secondPid.rows[0]!.pid);
        await first.query("COMMIT"); firstStarted = false; firstCommitted = true;
        const result = await secondOutcome;
        assert.equal(result.ok, false, "second concurrent creation must reject after the first commits");
        if (!result.ok) assert.ok(result.error instanceof ApiError && result.error.code === "PROMOTION_OVERLAP");
        await second.query("ROLLBACK"); secondStarted = false;

        const persisted = await pool.query<{ promotions: number; audit_events: number }>(`SELECT
          (SELECT count(*)::int FROM public.customer_plan_promotions WHERE name=$1) AS promotions,
          (SELECT count(*)::int FROM public.customer_plan_promotion_audit_events audit
             JOIN public.customer_plan_promotions promotion ON promotion.id=audit.promotion_id WHERE promotion.name=$1) AS audit_events`, [firstName]);
        assert.deepEqual(persisted.rows[0], { promotions: 1, audit_events: 1 });
      } finally {
        if (firstStarted) await first.query("ROLLBACK").catch(() => undefined);
        if (secondOutcome) await secondOutcome.catch(() => undefined);
        if (secondStarted) await second.query("ROLLBACK").catch(() => undefined);
        first.release(); second.release(); observer.release();
        // The committed winner and its append-only audit event are unique synthetic
        // records in a non-checkout historical window; they cannot be safely deleted.
        void firstCommitted;
      }
    });
  } finally {
    await pool.end();
  }
});
