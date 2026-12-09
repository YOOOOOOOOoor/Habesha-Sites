import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";
import { env } from "../config/env.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { getPlatformAnalytics } from "./platformAnalyticsService.js";
import { randomUUID } from "node:crypto";

const approvedTarget = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

test("PostgreSQL executes every platform analytics query for all ranges on an empty migrated schema", {
  skip: !approvedTarget ? "requires explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("PostgreSQL target is not the approved isolated test database.");
  try {
    const client = await pool.connect();
    try {
      const schema = await client.query<{ users: string | null; lifecycle: string | null; payments: string | null; subscriptions: string | null; activity: string | null }>(`SELECT
        to_regclass('public.users')::text users,
        to_regclass('public.customer_lifecycles')::text lifecycle,
        to_regclass('public.customer_payment_requests')::text payments,
        to_regclass('public.customer_subscription_events')::text subscriptions,
        to_regclass('public.activity_events')::text activity`);
      assert.ok(schema.rows[0]?.users && schema.rows[0]?.lifecycle && schema.rows[0]?.payments && schema.rows[0]?.subscriptions && schema.rows[0]?.activity,
        "the isolated target must have the analytics schema migrations applied");
    } finally { client.release(); }

    for (const range of ["7d", "30d", "90d", "year", "all"] as const) {
      const result = await getPlatformAnalytics(range, pool);
      assert.equal(result.range, range);
      assert.equal(result.customers.total, 0);
      assert.equal(result.websites.total, 0);
      assert.equal(result.revenue.verifiedPayments, 0);
      assert.deepEqual(result.revenue.totalByCurrency, []);
      assert.deepEqual(result.activity, []);
      assert.equal(result.period.bucket, range === "all" ? "month" : "day");
    }
  } finally { await pool.end(); }
});

test("PostgreSQL analytics aggregates development-like customers, websites, subscriptions, verified payments, currencies and bounded activity", {
  skip: !approvedTarget ? "requires explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("PostgreSQL target is not the approved isolated test database.");
  const client = await pool.connect();
  const ids = Array.from({ length: 5 }, () => randomUUID());
  const adminId = randomUUID();
  const websiteIds = Array.from({ length: 3 }, () => randomUUID());
  const versionId = randomUUID();
  const priceIds = Array.from({ length: 3 }, () => randomUUID());
  const requestIds = Array.from({ length: 4 }, () => randomUUID());
  const receiptIds = Array.from({ length: 3 }, () => randomUUID());
  const paymentIds = Array.from({ length: 3 }, () => randomUUID());
  const cashId = randomUUID();
  const suffix = randomUUID().replaceAll("-", "");
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role) VALUES($1,$2,'test-only','Analytics Admin','admin')", [adminId, `analytics-admin-${suffix}@example.test`]);
    for (const [index, id] of ids.entries()) await client.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role) VALUES($1,$2,'test-only',$3,'client')", [id, `analytics-client-${index}-${suffix}@example.test`, `Analytics Customer ${index}`]);
    await client.query(`UPDATE public.customer_plan_assignments SET plan_key=CASE user_id WHEN $1 THEN 'free' WHEN $2 THEN 'basic' WHEN $3 THEN 'premium' WHEN $4 THEN 'free' WHEN $5 THEN 'premium' END WHERE user_id=ANY($6::uuid[])`, [...ids, ids]);
    await client.query(`UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=transaction_timestamp()-interval '1 month',subscription_expires_at=transaction_timestamp()+interval '10 days' WHERE customer_id=$1`, [ids[0]]);
    await client.query(`UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=transaction_timestamp()-interval '13 months',subscription_expires_at=transaction_timestamp()-interval '1 day' WHERE customer_id=$1`, [ids[1]]);
    await client.query("UPDATE public.customer_lifecycles SET subscription_state='manually_deactivated' WHERE customer_id=$1", [ids[2]]);
    await client.query("UPDATE public.customer_lifecycles SET activation_state='invited' WHERE customer_id=$1", [ids[3]]);
    await client.query("UPDATE public.customer_lifecycles SET subscription_state='active' WHERE customer_id=$1", [ids[4]]);

    for (const [index, id] of websiteIds.entries()) await client.query("INSERT INTO public.websites(id,slug,status,created_by_user_id) VALUES($1,$2,$3,$4)", [id, `analytics-${index}-${suffix}`, index === 2 ? "suspended" : "active", adminId]);
    await client.query("INSERT INTO public.website_versions(id,website_id,version_number,template_key,template_revision,content_snapshot,published_by_user_id) VALUES($1,$2,1,'cafe','1','{}'::jsonb,$3)", [versionId, websiteIds[0], adminId]);
    await client.query("UPDATE public.websites SET published_version_id=$2 WHERE id=$1", [websiteIds[0], versionId]);
    await client.query(`INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,occurred_at)
      SELECT gen_random_uuid(),$1,$2,'analytics.test_event','website',transaction_timestamp()-n*interval '1 minute' FROM generate_series(1,20) n`, [websiteIds[0], ids[0]]);
    await client.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,occurred_at) VALUES($1,$2,$3,'website.owner_invitation_accepted','website_owner_invitation',transaction_timestamp()+interval '1 second')", [randomUUID(), websiteIds[0], ids[0]]);

    const currencies = ["ETB", "USD", "EUR"];
    for (const [index, plan] of ["free", "basic", "premium"].entries()) await client.query(`INSERT INTO public.customer_plan_prices(id,plan_key,currency,billing_period,amount,created_by_user_id,updated_by_user_id)
      VALUES($1,$2,$3,$4,$5,$6,$6)`, [priceIds[index], plan, currencies[index], index === 2 ? "manual" : "annual", 100 + index, adminId]);
    const changeData = [
      [ids[1], "free", "basic", "approved"],
      [ids[0], "free", "basic", "awaiting_payment"],
      [ids[2], "premium", "free", "rejected"],
      [ids[3], "free", "premium", "approved"],
    ] as const;
    for (const [index, [customerId, current, requested, status]] of changeData.entries()) await client.query(`INSERT INTO public.customer_plan_change_requests(id,customer_id,current_plan_key,requested_plan_key,status,decided_by_user_id,decided_at)
      VALUES($1,$2,$3,$4,$5,CASE WHEN $5='awaiting_payment' THEN NULL::uuid ELSE $6::uuid END,CASE WHEN $5='awaiting_payment' THEN NULL::timestamptz ELSE transaction_timestamp() END)`, [requestIds[index], customerId, current, requested, status, adminId]);
    for (const [index, customerId] of [ids[1], ids[0], ids[2]].entries()) await client.query("INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes) VALUES($1,$2,$3,'image/png',1)", [receiptIds[index], customerId, `${receiptIds[index]}.png`]);
    await client.query(`INSERT INTO public.customer_payment_requests(id,customer_id,plan_change_request_id,plan_key,price_id,billing_period,amount,currency,method,transaction_reference,receipt_id,status,reviewed_by_user_id,reviewed_at,rejection_reason)
      VALUES($1,$2,$3,'basic',$4,'annual',125,'USD','cbe',$5,$6,'approved',$7,transaction_timestamp(),NULL),
            ($8,$9,$10,'basic',$4,'annual',800,'USD','telebirr',$11,$12,'pending',NULL,NULL,NULL),
            ($13,$14,$15,'free',$16,'annual',700,'ETB','cbe',$17,$18,'rejected',$7,transaction_timestamp(),'Test rejection')`,
    [paymentIds[0], ids[1], requestIds[0], priceIds[1], `verified-${suffix}`, receiptIds[0], adminId,
      paymentIds[1], ids[0], requestIds[1], `pending-${suffix}`, receiptIds[1],
      paymentIds[2], ids[2], requestIds[2], priceIds[0], `rejected-${suffix}`, receiptIds[2]]);
    await client.query("INSERT INTO public.payment_audit_events(payment_request_id,admin_user_id,action) VALUES($1,$2,'approved'),($3,$2,'rejected')", [paymentIds[0], adminId, paymentIds[2]]);
    await client.query(`INSERT INTO public.admin_cash_payments(id,customer_id,plan_change_request_id,plan_key,price_id,amount,currency,accepted_by_user_id,paid_at)
      VALUES($1,$2,$3,'premium',$4,200,'EUR',$5,transaction_timestamp())`, [cashId, ids[3], requestIds[3], priceIds[2], adminId]);
    await client.query("INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type) VALUES($1,'free','activated'),($2,'basic','renewed'),($3,'premium','business_plus_deactivated')", [ids[0], ids[1], ids[2]]);

    const wrappedClient: DatabaseClient = {
      async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) { return client.query<Row>(sql, values as never) as Promise<QueryResult<Row>>; },
      release() {},
    };
    const transactionPool: ManagedDatabasePool = { async connect() { return wrappedClient; }, async end() {} };
    const results = [];
    for (const range of ["7d", "30d", "90d", "year", "all"] as const) results.push(await getPlatformAnalytics(range, transactionPool));
    for (const ranged of results) {
      assert.equal(ranged.customers.total, 5);
      assert.equal(ranged.websites.total, 3);
      assert.equal(ranged.revenue.verifiedPayments, 2);
    }
    const result = results[1]!;
    assert.equal(result.customers.total, 5, "admin user must not count as a customer");
    assert.equal(result.customers.invited, 1);
    assert.equal(result.customers.newInPeriod, 5);
    assert.equal(result.websites.total, 3);
    assert.equal(result.websites.published, 1);
    assert.equal(result.websites.unpublished, 2);
    assert.equal(result.websites.suspended, 1, "suspension is independent of publication state");
    assert.equal(result.subscriptions.essential, 1);
    assert.equal(result.subscriptions.professional, 0, "expired annual plan is not active");
    assert.equal(result.subscriptions.expiredAnnual, 1);
    assert.equal(result.subscriptions.businessPlus, 1);
    assert.equal(result.subscriptions.manuallyDeactivatedBusinessPlus, 1);
    assert.equal(result.subscriptions.activationsInPeriod, 1);
    assert.equal(result.subscriptions.renewalsInPeriod, 1);
    assert.equal(result.revenue.verifiedPayments, 2, "pending and rejected payments must be excluded");
    assert.deepEqual(result.revenue.totalByCurrency.map((item) => item.currency).sort(), ["EUR", "USD"].sort());
    assert.equal(result.revenue.totalByCurrency.some((item) => item.currency === "ETB"), false, "rejected ETB submission must not affect verified totals");
    assert.equal(result.revenue.totalByCurrency.find((item) => item.currency === "USD")?.amount, 125);
    assert.equal(result.revenue.totalByCurrency.find((item) => item.currency === "EUR")?.amount, 200);
    assert.equal(result.revenue.byMethod.find((item) => item.method === "cash")?.amount, 200);
    assert.equal(result.activity.length, 15, "recent activity must be bounded");
    assert.ok(result.activity.some((event) => event.action === "website.owner_invitation_accepted"));
    assert.ok(result.activity.every((event, index, events) => index === 0 || events[index - 1]!.occurredAt >= event.occurredAt));
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
