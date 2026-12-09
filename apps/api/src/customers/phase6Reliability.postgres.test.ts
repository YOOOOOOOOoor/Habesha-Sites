import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { Pool } from "pg";
import type { ManagedDatabasePool } from "../database/pool.js";
import { processDueCustomerLifecycles } from "./customerLifecycleService.js";
import {
  reconcileAdminEmailDelivery,
  requestAdminEmailDeliveryResend,
} from "./adminEmailDeliveryService.js";
import {
  createNotificationEmailDeliveryStore,
  processNotificationEmailBatch,
  type NotificationEmailProvider,
} from "./notificationEmailService.js";
import { test } from "node:test";

const disposableUrl = process.env.PHASE6_DISPOSABLE_DATABASE_URL;
const expectedDataDirectory = process.env.PHASE6_DISPOSABLE_PG_DATA_DIR;
const expectedDatabaseName = process.env.PHASE6_DISPOSABLE_DATABASE_NAME;
const expectedPort = process.env.PHASE6_DISPOSABLE_PG_PORT;
const parsedUrl = disposableUrl ? new URL(disposableUrl) : undefined;
const safeConfiguration = Boolean(parsedUrl && expectedDataDirectory && expectedDatabaseName && expectedPort
  && parsedUrl.protocol === "postgres:" && parsedUrl.hostname === "127.0.0.1"
  && parsedUrl.port === expectedPort && parsedUrl.pathname.slice(1) === expectedDatabaseName
  && /^habesha_phase6_batch2_[0-9a-f]{32}$/u.test(expectedDatabaseName)
  && resolve(expectedDataDirectory).toLowerCase().includes("habesha-phase6-batch2-"));
const pool = safeConfiguration ? new Pool({ connectionString: disposableUrl, max: 12, application_name: "phase6-disposable-reliability-tests" }) : undefined;
let targetVerified = false;
let postgresVersion = "";
const getPool = () => pool as unknown as ManagedDatabasePool;
const skipped = safeConfiguration ? false : "requires this run's loopback-only disposable Phase 6 PostgreSQL instance";

async function assertDisposableTarget() {
  if (!pool || !expectedDataDirectory || !expectedDatabaseName) throw new Error("Disposable PostgreSQL test target configuration is missing or unsafe.");
  if (targetVerified) return;
  const identity = await pool.query<{ database_name: string; data_directory: string; server_version: string }>(
    "SELECT current_database() AS database_name,current_setting('data_directory') AS data_directory,version() AS server_version");
  assert.equal(identity.rows[0]?.database_name, expectedDatabaseName, "test database must be the unique Phase 6 database owned by this run");
  assert.equal(resolve(identity.rows[0]!.data_directory).toLowerCase(), resolve(expectedDataDirectory).toLowerCase(), "server data directory must be the unique temporary directory created by this run");
  postgresVersion = identity.rows[0]!.server_version;
  await pool.query(`UPDATE public.customer_notification_email_delivery_attempts
    SET status='abandoned',finished_at=COALESCE(finished_at,clock_timestamp()),error_code='TEST_RUN_RECOVERY',error_message='Prior disposable test run reset.'
    WHERE status='claimed'`);
  await pool.query(`UPDATE public.customer_notification_email_delivery_attempts
    SET status='uncertain',finished_at=COALESCE(finished_at,clock_timestamp()),error_code='TEST_RUN_RECOVERY',error_message='Prior disposable test run reset.'
    WHERE status='sending'`);
  await pool.query(`UPDATE public.customer_notification_email_deliveries SET status='failed',next_attempt_at=NULL,lease_expires_at=NULL,accepted_at=NULL,
    last_error_code='TEST_RUN_RESET',last_error_message='Prior disposable test run reset.',updated_at=clock_timestamp()
    WHERE status IN ('pending','processing')`);
  await pool.query("UPDATE public.customer_notification_email_settings SET enabled_from=clock_timestamp() WHERE singleton");
  targetVerified = true;
  console.info(`DISPOSABLE_POSTGRES_VERSION=${postgresVersion}`);
}

async function runDatabaseTest(name: string, action: () => Promise<void>) {
  test(name, { skip: skipped }, async () => {
    await assertDisposableTarget();
    await action();
  });
}

async function createUser(role: "client" | "admin" | "staff" = "client", verifiedEmail = true): Promise<string> {
  const id = randomUUID();
  const email = `phase6-${id}@example.test`;
  await pool!.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'test-only-hash',$3,$4,true)", [id,email,`Phase 6 ${role}`,role]);
  if (verifiedEmail) await pool!.query("UPDATE public.users SET email_verified_at=clock_timestamp() WHERE id=$1", [id]);
  return id;
}

async function createNotification(userId: string, type = "payment_approved"): Promise<string> {
  const result = await pool!.query<{ id: string }>(`INSERT INTO public.customer_notifications
    (user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
    VALUES($1,$2,'Reliability fixture','Synthetic notification for isolated integration tests.','/customer/subscription',$3,$4)
    RETURNING id`, [userId,type,`phase6.test.${randomUUID()}`,randomUUID()]);
  return result.rows[0]!.id;
}

async function createPendingDelivery() {
  const userId = await createUser("client", true);
  await pool!.query("UPDATE public.customer_notification_email_settings SET enabled_from=clock_timestamp() WHERE singleton");
  const notificationId = await createNotification(userId);
  const store = createNotificationEmailDeliveryStore(getPool);
  assert.equal(await store.enqueueEligible(10), 1);
  const row = await pool!.query<{ id: string }>("SELECT id FROM public.customer_notification_email_deliveries WHERE notification_id=$1", [notificationId]);
  return { userId, notificationId, deliveryId: row.rows[0]!.id, store };
}

async function createUncertainDelivery() {
  const userId = await createUser("client", true);
  const adminId = await createUser("admin", false);
  const notificationId = await createNotification(userId);
  const email = await pool!.query<{ email: string }>("SELECT email FROM public.users WHERE id=$1", [userId]);
  const delivery = await pool!.query<{ id: string }>(`INSERT INTO public.customer_notification_email_deliveries
    (notification_id,user_id,recipient_email,status,attempt_count,last_error_code,last_error_message)
    VALUES($1,$2,$3,'uncertain',1,'SMTP_OUTCOME_UNKNOWN','SMTP acceptance could not be confirmed.') RETURNING id`, [notificationId,userId,email.rows[0]!.email]);
  await pool!.query(`INSERT INTO public.customer_notification_email_delivery_attempts
    (delivery_id,attempt_number,status,send_started_at,finished_at,error_code,error_message)
    VALUES($1,1,'uncertain',clock_timestamp(),clock_timestamp(),'SMTP_OUTCOME_UNKNOWN','SMTP acceptance could not be confirmed.')`, [delivery.rows[0]!.id]);
  return { userId, adminId, notificationId, deliveryId: delivery.rows[0]!.id, store: createNotificationEmailDeliveryStore(getPool) };
}

async function createActiveSubscription(expiry: Date) {
  const customerId = await createUser("client", false);
  const subscription = await pool!.query<{ id: string; plan_key: string }>("SELECT id,plan_key FROM public.customer_subscriptions WHERE customer_id=$1", [customerId]);
  const subscriptionId = subscription.rows[0]!.id;
  const started = new Date(expiry.getTime() - 365 * 24 * 60 * 60 * 1000);
  const period = await pool!.query<{ id: string }>(`INSERT INTO public.customer_subscription_periods
    (subscription_id,customer_id,sequence_number,plan_key,plan_display_name,billing_period,started_at,ends_at,source_kind,provenance,benefit_provenance)
    VALUES($1,$2,1,$3,'Essential','annual',$4,$5,'manual','manual_event','unknown_legacy') RETURNING id`,
  [subscriptionId,customerId,subscription.rows[0]!.plan_key,started,expiry]);
  await pool!.query("UPDATE public.customer_subscriptions SET status='active',current_period_id=$2 WHERE customer_id=$1", [customerId,period.rows[0]!.id]);
  await pool!.query("UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=$2,subscription_expires_at=$3 WHERE customer_id=$1", [customerId,started,expiry]);
  return { customerId, subscriptionId, periodId: period.rows[0]!.id, started };
}

async function assertPgError(operation: Promise<unknown>, expectedCode: string) {
  await assert.rejects(operation, (error: unknown) => {
    assert.equal((error as { code?: string }).code, expectedCode);
    return true;
  });
}

runDatabaseTest("attempt rows satisfy real PostgreSQL state, foreign-key, and uniqueness constraints", async () => {
  const fixture = await createPendingDelivery();
  const [job] = await fixture.store.claim(1,5,10_000);
  assert.ok(job);
  assert.equal(await fixture.store.enqueueEligible(10),0,"the same notification cannot get a duplicate original delivery");
  const attempt = await pool!.query<{ status: string; attempt_number: number }>("SELECT status,attempt_number FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=$1", [fixture.deliveryId]);
  assert.deepEqual(attempt.rows[0], { status: "claimed", attempt_number: 1 });
  await assertPgError(pool!.query(`INSERT INTO public.customer_notification_email_delivery_attempts(delivery_id,attempt_number,status) VALUES($1,2,'not-a-state')`, [fixture.deliveryId]), "23514");
  await assertPgError(pool!.query(`INSERT INTO public.customer_notification_email_delivery_attempts(delivery_id,attempt_number,status) VALUES($1,1,'claimed')`, [randomUUID()]), "23503");
  await assertPgError(pool!.query(`INSERT INTO public.customer_notification_email_delivery_attempts(delivery_id,attempt_number,status) VALUES($1,1,'claimed')`, [fixture.deliveryId]), "23505");
});

runDatabaseTest("unverified customer notifications do not enter the email worker queue", async () => {
  const userId = await createUser("client",false);
  await pool!.query("UPDATE public.customer_notification_email_settings SET enabled_from=clock_timestamp() WHERE singleton");
  const notificationId = await createNotification(userId);
  const store=createNotificationEmailDeliveryStore(getPool);
  assert.equal(await store.enqueueEligible(10),1);
  const state=await pool!.query<{status:string;recipient_email:string|null;error_code:string}>("SELECT status,recipient_email,last_error_code AS error_code FROM public.customer_notification_email_deliveries WHERE notification_id=$1",[notificationId]);
  assert.deepEqual(state.rows[0],{status:"suppressed",recipient_email:null,error_code:"EMAIL_NOT_VERIFIED"});
  assert.deepEqual(await store.claim(10,5,10_000),[]);
});

runDatabaseTest("expired pre-send claims recover as abandoned attempts and remain available for retry", async () => {
  const fixture = await createPendingDelivery();
  const [first] = await fixture.store.claim(1,5,10_000);
  assert.ok(first);
  await pool!.query("UPDATE public.customer_notification_email_deliveries SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [fixture.deliveryId]);
  assert.deepEqual(await fixture.store.claim(1,5,10_000), []);
  const recovered = await pool!.query<{ status: string; attempt_count: number; attempt_status: string }>(`SELECT delivery.status,delivery.attempt_count,attempt.status AS attempt_status
    FROM public.customer_notification_email_deliveries delivery JOIN public.customer_notification_email_delivery_attempts attempt ON attempt.delivery_id=delivery.id
    WHERE delivery.id=$1 AND attempt.attempt_number=1`, [fixture.deliveryId]);
  assert.deepEqual(recovered.rows[0], { status: "pending", attempt_count: 1, attempt_status: "abandoned" });
  await pool!.query("UPDATE public.customer_notification_email_deliveries SET next_attempt_at=clock_timestamp() WHERE id=$1", [fixture.deliveryId]);
  const [second] = await fixture.store.claim(1,5,10_000);
  assert.equal(second?.attemptCount,2);
  const history = await pool!.query<{ attempt_number: number; status: string }>("SELECT attempt_number,status FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=$1 ORDER BY attempt_number", [fixture.deliveryId]);
  assert.deepEqual(history.rows, [{ attempt_number: 1, status: "abandoned" },{ attempt_number: 2, status: "claimed" }]);
});

runDatabaseTest("fake SMTP unknown outcome is quarantined and not automatically retried", async () => {
  const fixture = await createPendingDelivery();
  let sends = 0;
  const fakeProvider: NotificationEmailProvider = { async send() { sends += 1; throw Object.assign(new Error("synthetic timeout"), { code: "ETIMEDOUT" }); } };
  const first = await processNotificationEmailBatch({ store: fixture.store, provider: fakeProvider, appOrigin: "https://example.test" });
  assert.deepEqual(first, { claimed: 1, accepted: 0, retrying: 0, failed: 0, uncertain: 1 });
  const second = await processNotificationEmailBatch({ store: fixture.store, provider: fakeProvider, appOrigin: "https://example.test" });
  assert.equal(second.claimed,0);assert.equal(sends,1);
  const state = await pool!.query<{ status: string; attempt_status: string; attempt_count: number }>(`SELECT delivery.status,attempt.status AS attempt_status,delivery.attempt_count
    FROM public.customer_notification_email_deliveries delivery JOIN public.customer_notification_email_delivery_attempts attempt ON attempt.delivery_id=delivery.id WHERE delivery.id=$1`, [fixture.deliveryId]);
  assert.deepEqual(state.rows[0], { status: "uncertain", attempt_status: "uncertain", attempt_count: 1 });
});

runDatabaseTest("an expired in-flight SMTP lease becomes uncertain and is never reclaimed automatically", async () => {
  const fixture = await createPendingDelivery();
  const [job] = await fixture.store.claim(1,5,10_000);
  assert.ok(job);
  await fixture.store.markSending(job.id,job.attemptCount,10_000);
  await pool!.query("UPDATE public.customer_notification_email_deliveries SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [fixture.deliveryId]);
  assert.deepEqual(await fixture.store.claim(1,5,10_000),[]);
  const state = await pool!.query<{ status: string; attempt_status: string; attempts: number }>(`SELECT delivery.status,attempt.status AS attempt_status,
    (SELECT count(*)::int FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=delivery.id) AS attempts
    FROM public.customer_notification_email_deliveries delivery JOIN public.customer_notification_email_delivery_attempts attempt ON attempt.delivery_id=delivery.id WHERE delivery.id=$1`, [fixture.deliveryId]);
  assert.deepEqual(state.rows[0], { status: "uncertain", attempt_status: "uncertain", attempts: 1 });
});

runDatabaseTest("concurrent PostgreSQL workers skip locked deliveries and only one obtains the claim", async () => {
  const fixture = await createPendingDelivery();
  const lockHolder = await pool!.connect();
  try {
    await lockHolder.query("BEGIN");
    await lockHolder.query("SELECT id FROM public.customer_notification_email_deliveries WHERE id=$1 FOR UPDATE", [fixture.deliveryId]);
    assert.deepEqual(await fixture.store.claim(1,5,10_000), []);
  } finally {
    await lockHolder.query("ROLLBACK");
    lockHolder.release();
  }
  const independentPool = new Pool({ connectionString: disposableUrl!, max: 1, application_name: "phase6-independent-worker-test" });
  const connectionA = await pool!.connect(), connectionB = await independentPool.connect();
  try {
    const pids = await Promise.all([connectionA.query<{ pid: number }>("SELECT pg_backend_pid() AS pid"),connectionB.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")]);
    assert.notEqual(pids[0]!.rows[0]!.pid,pids[1]!.rows[0]!.pid,"workers are backed by separate PostgreSQL sessions");
  } finally { connectionA.release();connectionB.release(); }
  try {
    const independentStore=createNotificationEmailDeliveryStore(()=>independentPool as unknown as ManagedDatabasePool);
    const claimed = await Promise.all([fixture.store.claim(1,5,10_000),independentStore.claim(1,5,10_000)]);
    assert.equal(claimed.flat().length,1);
  } finally { await independentPool.end(); }
  const attempts = await pool!.query<{ count: number }>("SELECT count(*)::int AS count FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=$1", [fixture.deliveryId]);
  assert.equal(attempts.rows[0]?.count,1);
});

runDatabaseTest("lease renewal blocks recovery, and a stale pre-send worker cannot overwrite a newer attempt", async () => {
  const fixture = await createPendingDelivery();
  const [first] = await fixture.store.claim(1,5,80);
  assert.ok(first);
  await fixture.store.markSending(first.id,first.attemptCount,1_000);
  await new Promise(resolveWait => setTimeout(resolveWait,120));
  assert.deepEqual(await fixture.store.claim(1,5,10_000),[],"renewed lease must prevent a second worker from reclaiming it");

  const staleFixture = await createPendingDelivery();
  const [stale] = await staleFixture.store.claim(1,5,80);
  assert.ok(stale);
  await pool!.query("UPDATE public.customer_notification_email_delivery_attempts SET claimed_at=clock_timestamp()-interval '2 seconds' WHERE delivery_id=$1 AND attempt_number=1", [staleFixture.deliveryId]);
  await pool!.query("UPDATE public.customer_notification_email_deliveries SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [staleFixture.deliveryId]);
  assert.deepEqual(await staleFixture.store.claim(1,5,10_000),[]);
  const firstAttempt = await pool!.query<{ status: string }>("SELECT status FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=$1 AND attempt_number=1", [staleFixture.deliveryId]);
  assert.equal(firstAttempt.rows[0]?.status,"abandoned");
  await pool!.query("UPDATE public.customer_notification_email_deliveries SET next_attempt_at=clock_timestamp() WHERE id=$1", [staleFixture.deliveryId]);
  const [second] = await staleFixture.store.claim(1,5,10_000);
  assert.equal(second?.attemptCount,2);
  await staleFixture.store.markSending(second!.id,second!.attemptCount,10_000);
  await assert.rejects(staleFixture.store.markAccepted(stale!.id,stale!.attemptCount,"stale-worker-message"));
  const state = await pool!.query<{ status: string; attempt_count: number; attempt_status: string }>(`SELECT delivery.status,delivery.attempt_count,attempt.status AS attempt_status
    FROM public.customer_notification_email_deliveries delivery JOIN public.customer_notification_email_delivery_attempts attempt ON attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count WHERE delivery.id=$1`, [staleFixture.deliveryId]);
  assert.deepEqual(state.rows[0], { status: "processing", attempt_count: 2, attempt_status: "sending" });
});

runDatabaseTest("parallel lifecycle workers serialize one expiry transition and notification", async () => {
  const expiry = new Date(Date.now()-60_000);
  const fixture = await createActiveSubscription(expiry);
  const results = await Promise.all([processDueCustomerLifecycles(10,getPool),processDueCustomerLifecycles(10,getPool)]);
  const state = await pool!.query<{ subscription_state: string; event_count: number; notification_count: number }>(`SELECT lifecycle.subscription_state,
    (SELECT count(*)::int FROM public.customer_subscription_events WHERE customer_id=$1 AND event_type='grace_started') AS event_count,
    (SELECT count(*)::int FROM public.customer_notifications WHERE user_id=$1 AND notification_type='subscription_grace_started') AS notification_count
    FROM public.customer_lifecycles lifecycle WHERE lifecycle.customer_id=$1`, [fixture.customerId]);
  assert.equal(state.rows[0]?.subscription_state,"grace");
  assert.equal(state.rows[0]?.event_count,1);assert.equal(state.rows[0]?.notification_count,1);
  assert.ok(results.some(value=>value>0),"a worker processes the due lifecycle transition");
});

runDatabaseTest("reminder polling is expiry-scoped, concurrent-safe, and renewal expiry creates new identities", async () => {
  const expiresAt = new Date(Date.now()+12*60*60*1000);
  const fixture = await createActiveSubscription(expiresAt);
  const results = await Promise.all([processDueCustomerLifecycles(10,getPool),processDueCustomerLifecycles(10,getPool)]);
  await processDueCustomerLifecycles(10,getPool);
  const firstCount = await pool!.query<{ count: number; seven_day_notifications: number; one_day_notifications: number }>(`SELECT count(*)::int AS count,
    (SELECT count(*)::int FROM public.customer_notifications WHERE user_id=$1 AND notification_type='subscription_expiring_7_days') AS seven_day_notifications,
    (SELECT count(*)::int FROM public.customer_notifications WHERE user_id=$1 AND notification_type='subscription_expiring_1_day') AS one_day_notifications
    FROM public.customer_subscription_expiry_reminders WHERE customer_id=$1 AND subscription_expires_at=$2`, [fixture.customerId,expiresAt]);
  assert.equal(firstCount.rows[0]?.count,2);assert.equal(firstCount.rows[0]?.seven_day_notifications,1);assert.equal(firstCount.rows[0]?.one_day_notifications,1);
  assert.ok(results.some(value=>value>0));
  const reminderIdentity=await pool!.query<{ id:string; reminder_days:number }>("SELECT id,reminder_days FROM public.customer_subscription_expiry_reminders WHERE customer_id=$1 AND subscription_expires_at=$2",[fixture.customerId,expiresAt]);
  await assertPgError(pool!.query("INSERT INTO public.customer_subscription_expiry_reminders(customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,7)",[fixture.customerId,expiresAt]),"23505");
  await assertPgError(pool!.query("UPDATE public.customer_subscription_expiry_reminders SET reminder_days=1 WHERE id=$1",[reminderIdentity.rows[0]!.id]),"55000");
  await assertPgError(pool!.query("DELETE FROM public.customer_subscription_expiry_reminders WHERE id=$1",[reminderIdentity.rows[0]!.id]),"55000");

  const renewedExpiry = new Date(expiresAt.getTime()+60_000);
  const nextPeriod = await pool!.query<{ id: string }>(`INSERT INTO public.customer_subscription_periods
    (subscription_id,customer_id,sequence_number,plan_key,plan_display_name,billing_period,started_at,ends_at,source_kind,provenance,benefit_provenance)
    VALUES($1,$2,2,'free','Essential','annual',$3,$4,'manual','manual_event','unknown_legacy') RETURNING id`, [fixture.subscriptionId,fixture.customerId,expiresAt,renewedExpiry]);
  await pool!.query("UPDATE public.customer_subscriptions SET current_period_id=$2 WHERE customer_id=$1", [fixture.customerId,nextPeriod.rows[0]!.id]);
  await pool!.query("UPDATE public.customer_lifecycles SET subscription_started_at=$2,subscription_expires_at=$3 WHERE customer_id=$1", [fixture.customerId,expiresAt,renewedExpiry]);
  await processDueCustomerLifecycles(10,getPool);
  const identities = await pool!.query<{ expiry: Date; count: number }>(`SELECT subscription_expires_at AS expiry,count(*)::int AS count FROM public.customer_subscription_expiry_reminders
    WHERE customer_id=$1 GROUP BY subscription_expires_at ORDER BY subscription_expires_at`, [fixture.customerId]);
  assert.equal(identities.rows.length,2);assert.deepEqual(identities.rows.map(row=>row.count),[2,2]);
});

runDatabaseTest("failed lifecycle notification transaction leaves neither transition nor reminder record", async () => {
  const expiry = new Date(Date.now()+6*24*60*60*1000);
  const fixture = await createActiveSubscription(expiry);
  await pool!.query(`CREATE FUNCTION public.phase6_reliability_test_fail_notification() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.user_id='${fixture.customerId}'::uuid THEN RAISE EXCEPTION 'synthetic notification failure'; END IF; RETURN NEW; END $$`);
  await pool!.query("CREATE TRIGGER phase6_reliability_test_fail_notification BEFORE INSERT ON public.customer_notifications FOR EACH ROW EXECUTE FUNCTION public.phase6_reliability_test_fail_notification()");
  try {
    await assert.rejects(processDueCustomerLifecycles(10,getPool));
    const counts = await pool!.query<{ reminders: number; notifications: number }>(`SELECT
      (SELECT count(*)::int FROM public.customer_subscription_expiry_reminders WHERE customer_id=$1) AS reminders,
      (SELECT count(*)::int FROM public.customer_notifications WHERE user_id=$1) AS notifications`, [fixture.customerId]);
    assert.deepEqual(counts.rows[0], { reminders: 0, notifications: 0 });
  } finally {
    await pool!.query("DROP TRIGGER IF EXISTS phase6_reliability_test_fail_notification ON public.customer_notifications");
    await pool!.query("DROP FUNCTION IF EXISTS public.phase6_reliability_test_fail_notification()");
  }
});

runDatabaseTest("cancelled and expired subscriptions do not acquire upcoming reminder records",async()=>{
  const canceled=await createActiveSubscription(new Date(Date.now()+12*60*60*1000));
  await pool!.query("UPDATE public.customer_lifecycles SET subscription_state='cancelled' WHERE customer_id=$1",[canceled.customerId]);
  await pool!.query("UPDATE public.customer_subscriptions SET status='cancelled' WHERE customer_id=$1",[canceled.customerId]);
  const expired=await createActiveSubscription(new Date(Date.now()-60_000));
  await pool!.query("UPDATE public.customer_lifecycles SET subscription_state='expired' WHERE customer_id=$1",[expired.customerId]);
  await pool!.query("UPDATE public.customer_subscriptions SET status='expired' WHERE customer_id=$1",[expired.customerId]);
  await processDueCustomerLifecycles(10,getPool);
  const result=await pool!.query<{count:number}>("SELECT count(*)::int AS count FROM public.customer_subscription_expiry_reminders WHERE customer_id=ANY($1::uuid[])",[[canceled.customerId,expired.customerId]]);
  assert.equal(result.rows[0]?.count,0);
});

runDatabaseTest("competing administrator decisions serialize and preserve one immutable audit result", async () => {
  const fixture = await createUncertainDelivery();
  assert.deepEqual(await fixture.store.claim(10,5,10_000),[]);
  const adminTwo = await createUser("admin",false);
  const decisions = await Promise.allSettled([
    reconcileAdminEmailDelivery({deliveryId:fixture.deliveryId,adminUserId:fixture.adminId,decision:"confirmed_accepted",reason:"Provider log verified acceptance.",evidenceReference:"provider-log-1"},getPool),
    reconcileAdminEmailDelivery({deliveryId:fixture.deliveryId,adminUserId:adminTwo,decision:"confirmed_not_accepted",reason:"Provider log verified rejection.",evidenceReference:"provider-log-2"},getPool),
  ]);
  assert.equal(decisions.filter(result=>result.status==="fulfilled").length,1);
  assert.equal(decisions.filter(result=>result.status==="rejected").length,1);
  const history = await pool!.query<{ status: string; actions: number; attempts: number }>(`SELECT delivery.status,
    (SELECT count(*)::int FROM public.customer_notification_email_reconciliation_actions WHERE delivery_id=$1) AS actions,
    (SELECT count(*)::int FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=$1) AS attempts
    FROM public.customer_notification_email_deliveries delivery WHERE delivery.id=$1`, [fixture.deliveryId]);
  assert.ok(["accepted","failed"].includes(history.rows[0]!.status));
  assert.equal(history.rows[0]?.actions,1);assert.equal(history.rows[0]?.attempts,1);
  await assertPgError(pool!.query("UPDATE public.customer_notification_email_reconciliation_actions SET reason='altered' WHERE delivery_id=$1",[fixture.deliveryId]),"55000");
  await assertPgError(pool!.query("DELETE FROM public.customer_notification_email_reconciliation_actions WHERE delivery_id=$1",[fixture.deliveryId]),"55000");
});

runDatabaseTest("email workers cannot claim an uncertain delivery while reconciliation holds its row lock", async () => {
  const fixture = await createUncertainDelivery();
  const reconciliationLock = await pool!.connect();
  try {
    await reconciliationLock.query("BEGIN");
    await reconciliationLock.query("SELECT id FROM public.customer_notification_email_deliveries WHERE id=$1 FOR UPDATE",[fixture.deliveryId]);
    const decision = reconcileAdminEmailDelivery({deliveryId:fixture.deliveryId,adminUserId:fixture.adminId,decision:"confirmed_accepted",reason:"External provider record matched.",evidenceReference:"provider-record-42"},getPool);
    await new Promise(resolveWait=>setTimeout(resolveWait,30));
    assert.deepEqual(await fixture.store.claim(10,5,10_000),[]);
    await reconciliationLock.query("COMMIT");
    await decision;
  } catch (error) {
    await reconciliationLock.query("ROLLBACK").catch(()=>undefined);
    throw error;
  } finally { reconciliationLock.release(); }
  const final=await pool!.query<{status:string;attempts:number}>(`SELECT delivery.status,
    (SELECT count(*)::int FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=delivery.id) AS attempts
    FROM public.customer_notification_email_deliveries delivery WHERE delivery.id=$1`,[fixture.deliveryId]);
  assert.deepEqual(final.rows[0],{status:"accepted",attempts:1});
});

runDatabaseTest("concurrent resend requests create one linked delivery and failed audit insertion rolls back all state", async () => {
  const fixture = await createUncertainDelivery();
  await assert.rejects(requestAdminEmailDeliveryResend({deliveryId:fixture.deliveryId,adminUserId:fixture.adminId,reason:"Customer request without acknowledgement.",acknowledgeDuplicateRisk:false},getPool));
  const withoutReason = await createUncertainDelivery();
  await assert.rejects(requestAdminEmailDeliveryResend({deliveryId:withoutReason.deliveryId,adminUserId:withoutReason.adminId,reason:"",acknowledgeDuplicateRisk:true},getPool));
  const noReasonState=await pool!.query<{status:string;resends:number;actions:number}>(`SELECT original.status,
    (SELECT count(*)::int FROM public.customer_notification_email_deliveries resend WHERE resend.resend_of_delivery_id=original.id) AS resends,
    (SELECT count(*)::int FROM public.customer_notification_email_reconciliation_actions action WHERE action.delivery_id=original.id) AS actions
    FROM public.customer_notification_email_deliveries original WHERE original.id=$1`,[withoutReason.deliveryId]);
  assert.deepEqual(noReasonState.rows[0],{status:"uncertain",resends:0,actions:0});
  const resends = await Promise.allSettled([
    requestAdminEmailDeliveryResend({deliveryId:fixture.deliveryId,adminUserId:fixture.adminId,reason:"Explicit customer request; duplicate risk accepted.",acknowledgeDuplicateRisk:true},getPool),
    requestAdminEmailDeliveryResend({deliveryId:fixture.deliveryId,adminUserId:fixture.adminId,reason:"Explicit customer request; duplicate risk accepted.",acknowledgeDuplicateRisk:true},getPool),
  ]);
  assert.equal(resends.filter(result=>result.status==="fulfilled").length,1);
  assert.equal(resends.filter(result=>result.status==="rejected").length,1);
  const initial = await pool!.query<{ original_status: string; resend_count: number; actions: number; attempts: number; duplicate_risk_acknowledged: boolean }>(`SELECT original.status AS original_status,
    (SELECT count(*)::int FROM public.customer_notification_email_deliveries resend WHERE resend.resend_of_delivery_id=original.id) AS resend_count,
    (SELECT count(*)::int FROM public.customer_notification_email_reconciliation_actions action WHERE action.delivery_id=original.id) AS actions,
    (SELECT count(*)::int FROM public.customer_notification_email_delivery_attempts attempt WHERE attempt.delivery_id=original.id) AS attempts,
    (SELECT bool_and(duplicate_risk_acknowledged) FROM public.customer_notification_email_reconciliation_actions WHERE delivery_id=original.id) AS duplicate_risk_acknowledged
    FROM public.customer_notification_email_deliveries original WHERE original.id=$1`, [fixture.deliveryId]);
  assert.deepEqual(initial.rows[0], { original_status: "uncertain", resend_count: 1, actions: 1, attempts: 1, duplicate_risk_acknowledged: true });

  const rollbackFixture = await createUncertainDelivery();
  await assert.rejects(requestAdminEmailDeliveryResend({deliveryId:rollbackFixture.deliveryId,adminUserId:randomUUID(),reason:"This action must roll back if audit fails.",acknowledgeDuplicateRisk:true},getPool));
  const rollbackState = await pool!.query<{ status: string; resends: number; actions: number }>(`SELECT original.status,
    (SELECT count(*)::int FROM public.customer_notification_email_deliveries resend WHERE resend.resend_of_delivery_id=original.id) AS resends,
    (SELECT count(*)::int FROM public.customer_notification_email_reconciliation_actions action WHERE action.delivery_id=original.id) AS actions
    FROM public.customer_notification_email_deliveries original WHERE original.id=$1`, [rollbackFixture.deliveryId]);
  assert.deepEqual(rollbackState.rows[0], { status: "uncertain", resends: 0, actions: 0 });
});

test("the integration harness skips unless its loopback disposable target is explicitly supplied", { skip: skipped }, async () => {
  await assertDisposableTarget();
  assert.notEqual(postgresVersion,"");
});
