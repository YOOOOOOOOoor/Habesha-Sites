import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { loadMigrationFiles, getMigrationStatuses, type MigrationClient } from "../../../../database/scripts/migrationRunner.js";
import { resolveCustomerEntitlements, createCustomerEntitlementOverride, createEntitlementOverride, updateCustomerEntitlementOverride, cancelCustomerEntitlementOverride, listCustomerEntitlementAudit, listEntitlementAudit, processExpiredEntitlementOverrides } from "./entitlementService.js";
import { withRollbackTestTransaction } from "../subscriptions/postgresTestTransaction.js";

const TARGET = Object.freeze({ host: "127.0.0.1", port: "55432", database: "habesha_sites_cash_idempotency_test_20261124", user: "habesha_migration_test", targetClass: "test" });

function connectionString(): string {
  for (const [key, value] of Object.entries({ PGHOST: TARGET.host, PGPORT: TARGET.port, PGDATABASE: TARGET.database, PGUSER: TARGET.user, DATABASE_TARGET_CLASS: TARGET.targetClass })) {
    if (process.env[key] !== value) throw new Error(`Customer entitlement PostgreSQL test refused: ${key} must match the exact approved isolated target.`);
  }
  const password = process.env.PGPASSWORD;
  if (!password) throw new Error("Customer entitlement PostgreSQL test refused: PGPASSWORD is unavailable; no connection was attempted.");
  const url = new URL(`postgresql://${encodeURIComponent(TARGET.user)}@${TARGET.host}:${TARGET.port}/${TARGET.database}`);
  url.password = password;
  if (!isolatedPostgresTestPoolConfig(url.toString(), TARGET.targetClass)) throw new Error("Customer entitlement PostgreSQL test refused: exact-target guard rejected the test database.");
  return url.toString();
}

function transactionPool(client: PoolClient) {
  const serviceClient: DatabaseClient = {
    async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim().toUpperCase())) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      return client.query<Row>(sql, values as never);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return serviceClient; }, async end() {} };
  return () => pool;
}

async function verifyTargetAndMigration(client: PoolClient): Promise<void> {
  await client.query("BEGIN READ ONLY");
  try {
    const identity = await client.query<{ database: string; role: string; address: string; port: number }>("SELECT current_database() AS database,current_user AS role,inet_server_addr()::text AS address,inet_server_port() AS port");
    const actual = identity.rows[0];
    assert.ok(actual, "database identity query returned a row");
    assert.equal(actual.database, TARGET.database);
    assert.equal(actual.role, TARGET.user);
    assert.ok(actual.address === TARGET.host || actual.address === `${TARGET.host}/32`, "database server must be the exact IPv4 loopback address");
    assert.equal(actual.port, Number(TARGET.port));
    const directory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../database/migrations");
    const statuses = await getMigrationStatuses(client as unknown as MigrationClient, await loadMigrationFiles(directory));
    for (const status of statuses.filter(({ version }) => version <= "0053")) assert.equal(status.status, "applied", `migration ${status.version} must already be applied; this test never runs migrations`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

const pool = createIsolatedPostgresTestPool(connectionString(), process.env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
if (!pool) throw new Error("Customer entitlement PostgreSQL test refused: exact isolated target could not be constructed.");

test("customer entitlement overrides persist, isolate, override plan values, survive plan changes, and append immutable audit history", async () => {
  const identityClient = await pool.connect();
  try { await verifyTargetAndMigration(identityClient); } finally { identityClient.release(); }

  const client = await pool.connect();
  try {
    await withRollbackTestTransaction(client, async () => {
      const suffix = randomUUID().replaceAll("-", "");
      const adminId = randomUUID();
      const customerA = randomUUID();
      const customerB = randomUUID();
      await client.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'synthetic-entitlement-test','Synthetic Admin','admin',true),($3,$4,'synthetic-entitlement-test','Synthetic Customer A','client',true),($5,$6,'synthetic-entitlement-test','Synthetic Customer B','client',true)", [adminId, `entitlement-admin-${suffix}@example.test`, customerA, `entitlement-a-${suffix}@example.test`, customerB, `entitlement-b-${suffix}@example.test`]);
      const assigned = await client.query("UPDATE public.customer_plan_assignments SET plan_key='free' WHERE user_id=ANY($1::uuid[])", [[customerA, customerB]]);
      assert.equal(assigned.rowCount, 2, "both generated customer assignments are explicitly set to Essential for this scenario");

      const dbTime = (await client.query<{ now: Date }>("SELECT transaction_timestamp() AS now")).rows[0]!.now;
      const before = new Date(dbTime.getTime() - 60_000).toISOString();
      const future = new Date(dbTime.getTime() + 60 * 60_000).toISOString();
      const expiry = new Date(dbTime.getTime() + 2 * 60 * 60_000).toISOString();
      const assignments = await client.query<{ user_id: string; plan_key: string }>("SELECT user_id,plan_key FROM public.customer_plan_assignments WHERE user_id=ANY($1::uuid[]) ORDER BY user_id", [[customerA, customerB]]);
      assert.equal(assignments.rowCount, 2, "new synthetic customers receive their trigger-created plan assignments");
      assert.ok(assignments.rows.every(({ plan_key }) => plan_key === "free"));
      const planOverride = await createEntitlementOverride({ planKey: "free", featureKey: "custom_pages", value: true, startsAt: before, expiresAt: expiry, reason: "Synthetic plan-level grant" }, adminId, transactionPool(client));
      const customerOverride = await createCustomerEntitlementOverride({ customerUserId: customerA, featureKey: "custom_pages", value: false, startsAt: before, expiresAt: expiry, reason: "Synthetic customer restriction" }, adminId, transactionPool(client));
      const storedPlanOverride = await client.query<{ plan_key: string | null; customer_user_id: string | null; starts_at: Date; expires_at: Date }>("SELECT plan_key,customer_user_id,starts_at,expires_at FROM public.customer_plan_entitlement_overrides WHERE id=$1", [planOverride.id]);
      assert.equal(storedPlanOverride.rows[0]?.plan_key, "free");
      assert.equal(storedPlanOverride.rows[0]?.customer_user_id, null);
      assert.ok(storedPlanOverride.rows[0]!.starts_at <= dbTime && storedPlanOverride.rows[0]!.expires_at > dbTime, "plan override window is active at database transaction time");

      const resolvedA = await resolveCustomerEntitlements(customerA, client);
      const resolvedB = await resolveCustomerEntitlements(customerB, client);
      assert.equal(resolvedA.features.find(({ key }) => key === "custom_pages")?.value, false);
      assert.equal(resolvedA.features.find(({ key }) => key === "custom_pages")?.source, "customer_override");
      assert.equal(resolvedB.features.find(({ key }) => key === "custom_pages")?.value, true);
      assert.equal(resolvedB.features.find(({ key }) => key === "custom_pages")?.source, "override");

      const scheduled = await createCustomerEntitlementOverride({ customerUserId: customerA, featureKey: "visitor_analytics", value: true, startsAt: future, expiresAt: expiry, reason: "Synthetic scheduled grant" }, adminId, transactionPool(client));
      assert.equal((await resolveCustomerEntitlements(customerA, client)).features.find(({ key }) => key === "visitor_analytics")?.source, "plan");
      await client.query("UPDATE public.customer_plan_entitlement_overrides SET starts_at=transaction_timestamp() WHERE id=$1", [scheduled.id]);
      assert.equal((await resolveCustomerEntitlements(customerA, client)).features.find(({ key }) => key === "visitor_analytics")?.source, "customer_override");
      await client.query("UPDATE public.customer_plan_entitlement_overrides SET starts_at=transaction_timestamp()-interval '1 second',expires_at=transaction_timestamp() WHERE id=$1", [scheduled.id]);
      assert.equal((await resolveCustomerEntitlements(customerA, client)).features.find(({ key }) => key === "visitor_analytics")?.source, "plan");

      const expiredStart = new Date(dbTime.getTime() - 120_000).toISOString();
      const expiredEnd = new Date(dbTime.getTime() - 60_000).toISOString();
      const expiredPlan = await createEntitlementOverride({ planKey: "free", featureKey: "visitor_analytics", value: true, startsAt: expiredStart, expiresAt: expiredEnd, reason: "Synthetic expired plan grant" }, adminId, transactionPool(client));
      const expiredCustomer = await createCustomerEntitlementOverride({ customerUserId: customerA, featureKey: "visitor_analytics", value: true, startsAt: expiredStart, expiresAt: expiredEnd, reason: "Synthetic expired customer grant" }, adminId, transactionPool(client));
      assert.equal((await resolveCustomerEntitlements(customerB, client)).features.find(({ key }) => key === "visitor_analytics")?.source, "plan", "expired plan override is ineffective before expiry auditing runs");
      assert.equal((await resolveCustomerEntitlements(customerA, client)).features.find(({ key }) => key === "visitor_analytics")?.source, "plan", "expired customer override is ineffective before expiry auditing runs");

      const cancelledBeforeExpiry = await createCustomerEntitlementOverride({ customerUserId: customerA, featureKey: "priority_support", value: true, startsAt: before, expiresAt: expiry, reason: "Synthetic cancelled before expiry" }, adminId, transactionPool(client));
      await cancelCustomerEntitlementOverride(cancelledBeforeExpiry.id, "Synthetic cancellation before expiry", adminId, transactionPool(client));
      await client.query("UPDATE public.customer_plan_entitlement_overrides SET expires_at=transaction_timestamp()-interval '1 second' WHERE id=$1", [cancelledBeforeExpiry.id]);
      const futureUnexpired = await createCustomerEntitlementOverride({ customerUserId: customerA, featureKey: "team_member_limit", value: 8, startsAt: future, expiresAt: expiry, reason: "Synthetic future unexpired" }, adminId, transactionPool(client));

      await client.query("UPDATE public.customer_plan_assignments SET plan_key='basic' WHERE user_id=$1", [customerA]);
      const afterPlanChange = await resolveCustomerEntitlements(customerA, client);
      assert.equal(afterPlanChange.planKey, "basic");
      assert.equal(afterPlanChange.features.find(({ key }) => key === "custom_pages")?.value, false);
      assert.equal(afterPlanChange.features.find(({ key }) => key === "custom_pages")?.source, "customer_override");

      await updateCustomerEntitlementOverride(customerOverride.id, { value: true, startsAt: before, expiresAt: expiry, reason: "Synthetic edit reason" }, adminId, transactionPool(client));
      await cancelCustomerEntitlementOverride(customerOverride.id, "Synthetic cancellation reason", adminId, transactionPool(client));
      const history = await listCustomerEntitlementAudit({ customerUserId: customerA, limit: 20, offset: 0 }, transactionPool(client));
      assert.deepEqual(history.map(({ action }) => action).sort(), ["override.cancelled", "override.cancelled", "override.created", "override.created", "override.created", "override.created", "override.created", "override.updated"]);
      assert.ok(history.every(({ customerUserId }) => customerUserId === customerA));
      assert.ok(history.every(({ actorUserId }) => actorUserId === adminId));
      const customerCreations = history.filter(({ action }) => action === "override.created");
      assert.equal(customerCreations.length, 5);
      assert.deepEqual(customerCreations.map(({ overrideId }) => overrideId).sort(), [customerOverride.id, scheduled.id, expiredCustomer.id, cancelledBeforeExpiry.id, futureUnexpired.id].sort());
      assert.equal(customerCreations.find(({ overrideId }) => overrideId === customerOverride.id)?.metadata.reason, "Synthetic customer restriction");
      assert.equal(customerCreations.find(({ overrideId }) => overrideId === scheduled.id)?.metadata.reason, "Synthetic scheduled grant");
      assert.equal(customerCreations.find(({ overrideId }) => overrideId === expiredCustomer.id)?.metadata.reason, "Synthetic expired customer grant");
      assert.equal(customerCreations.find(({ overrideId }) => overrideId === cancelledBeforeExpiry.id)?.metadata.reason, "Synthetic cancelled before expiry");
      assert.equal(customerCreations.find(({ overrideId }) => overrideId === futureUnexpired.id)?.metadata.reason, "Synthetic future unexpired");
      const customerUpdate = history.find(({ action }) => action === "override.updated");
      assert.equal(customerUpdate?.overrideId, customerOverride.id);
      assert.equal(customerUpdate?.metadata.reason, "Synthetic edit reason");
      const customerCancellation = history.find(({ action, overrideId }) => action === "override.cancelled" && overrideId === customerOverride.id);
      assert.equal(customerCancellation?.overrideId, customerOverride.id);
      assert.equal(customerCancellation?.metadata.reason, "Synthetic cancellation reason");
      const earlyCancellation = history.find(({ action, overrideId }) => action === "override.cancelled" && overrideId === cancelledBeforeExpiry.id);
      assert.equal(earlyCancellation?.metadata.reason, "Synthetic cancellation before expiry");

      const planHistory = await listEntitlementAudit({ planKey: "free", featureKey: "custom_pages", limit: 100, offset: 0 }, transactionPool(client));
      const planCreation = planHistory.find(({ overrideId }) => overrideId === planOverride.id);
      assert.ok(planCreation, "plan-scoped creation is retained in plan audit history");
      assert.equal(planCreation.action, "override.created");
      assert.equal(planCreation.planKey, "free");
      assert.equal(planCreation.actorUserId, adminId);
      assert.equal(planCreation.metadata.reason, "Synthetic plan-level grant");

      let processed = 0;
      for (let pass = 0; pass < 100; pass += 1) {
        processed = await processExpiredEntitlementOverrides(1_000, transactionPool(client));
        if (processed === 0) break;
      }
      assert.equal(processed, 0, "processor drains all expired candidates in the test transaction");
      assert.equal(await processExpiredEntitlementOverrides(1_000, transactionPool(client)), 0, "second complete run is idempotent");
      const expiryEvents = await client.query<{ override_id: string; action_type: string; plan_key: string | null; customer_user_id: string | null; previous_value: unknown; metadata: Record<string, unknown>; occurred_at: Date }>(
        "SELECT override_id,action_type,plan_key,customer_user_id,previous_value,metadata,occurred_at FROM public.customer_plan_entitlement_audit_events WHERE override_id=ANY($1::uuid[]) AND action_type='override.expired' ORDER BY override_id",
        [[expiredPlan.id, expiredCustomer.id, scheduled.id, cancelledBeforeExpiry.id, futureUnexpired.id]],
      );
      assert.equal(expiryEvents.rows.length, 3, "both explicit expired overrides plus the expired scheduled override receive one event; cancelled/future overrides receive none");
      assert.equal(expiryEvents.rows.filter(({ override_id }) => override_id === expiredPlan.id).length, 1);
      assert.equal(expiryEvents.rows.filter(({ override_id }) => override_id === expiredCustomer.id).length, 1);
      assert.equal(expiryEvents.rows.filter(({ override_id }) => override_id === scheduled.id).length, 1);
      assert.equal(expiryEvents.rows.find(({ override_id }) => override_id === expiredPlan.id)?.plan_key, "free");
      assert.equal(expiryEvents.rows.find(({ override_id }) => override_id === expiredPlan.id)?.customer_user_id, null);
      assert.equal(expiryEvents.rows.find(({ override_id }) => override_id === expiredCustomer.id)?.plan_key, null);
      assert.equal(expiryEvents.rows.find(({ override_id }) => override_id === expiredCustomer.id)?.customer_user_id, customerA);
      assert.equal(expiryEvents.rows.find(({ override_id }) => override_id === expiredCustomer.id)?.previous_value, true);
      for (const event of expiryEvents.rows) {
        assert.equal(event.action_type, "override.expired");
        assert.ok(event.metadata.processedAt);
        assert.ok(event.metadata.startsAt);
        assert.ok(event.metadata.expiresAt);
        assert.ok(event.occurred_at instanceof Date);
      }
      const historyAfterExpiry = await listCustomerEntitlementAudit({ customerUserId: customerA, limit: 30, offset: 0 }, transactionPool(client));
      const originalIds = new Set(history.map(({ id }) => id));
      assert.deepEqual(historyAfterExpiry.filter(({ id }) => originalIds.has(id)).sort((a, b) => a.id.localeCompare(b.id)), history.sort((a, b) => a.id.localeCompare(b.id)), "expiry processing appends events without changing prior customer audit entries");
      const auditCount = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM public.customer_plan_entitlement_audit_events WHERE customer_user_id=$1", [customerA]);
      assert.equal(auditCount.rows[0]?.count, 10);
      const immutable = await client.query("UPDATE public.customer_plan_entitlement_audit_events SET metadata='{}'::jsonb WHERE customer_user_id=$1", [customerA]).then(() => false, () => true);
      assert.equal(immutable, true, "audit history rejects mutation");
      assert.ok(planOverride.id);
    });
  } finally { await pool.end(); }
});
