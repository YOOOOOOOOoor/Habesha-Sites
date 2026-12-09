import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { classifyEmailProviderFailure, createNotificationEmailDeliveryStore, emailRetryDelayMs, processNotificationEmailBatch, type NotificationEmailDeliveryStore, type NotificationEmailJob, type NotificationEmailProvider } from "./notificationEmailService.js";

const job: NotificationEmailJob = {
  id: "00000000-0000-4000-8000-000000000001", notificationId: "00000000-0000-4000-8000-000000000002",
  recipientEmail: "verified@example.test", customerName: "Customer", attemptCount: 1,
  notification: { type: "payment_submitted", title: "Payment submitted", message: "Your payment is being reviewed.", targetPath: "/customer/subscription" },
};

function fakeStore(jobs: NotificationEmailJob[] = [job]) {
  const calls: Array<{ name: string; values?: unknown[] }> = [];
  const store: NotificationEmailDeliveryStore = {
    async enqueueEligible(limit) { calls.push({ name: "enqueue", values: [limit] }); return 1; },
    async claim(limit, maxAttempts, leaseMs) { calls.push({ name: "claim", values: [limit, maxAttempts, leaseMs] }); return jobs; },
    async markSending(id, attemptNumber, leaseMs) { calls.push({ name: "sending", values: [id,attemptNumber,leaseMs] }); },
    async markAccepted(id, attemptNumber, providerMessageId) { calls.push({ name: "accepted", values: [id,attemptNumber,providerMessageId] }); },
    async scheduleRetry(id, attemptNumber, code, message, retryAt) { calls.push({ name: "retry", values: [id,attemptNumber,code,message,retryAt] }); },
    async markFailed(id, attemptNumber, status, code, message, outcome) { calls.push({ name: "failed", values: [id,attemptNumber,status,code,message,outcome] }); },
    async markUncertain(id,attemptNumber,code,message) { calls.push({ name: "uncertain", values: [id,attemptNumber,code,message] }); },
  };
  return { store, calls };
}

function recordingPool() {
  const statements: string[] = [];
  const parameters: unknown[][] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      statements.push(sql.trim());
      parameters.push(values ?? []);
      const rows = sql.includes("WITH candidates AS") ? [{ id: job.id }]
        : sql.includes("SELECT delivery.id,delivery.notification_id") ? [{ id: job.id, notification_id: job.notificationId, recipient_email: job.recipientEmail, attempt_count: 1, display_name: job.customerName, notification_type: job.notification.type, title: job.notification.title, message: job.notification.message, target_path: job.notification.targetPath }]
          : [];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, statements, parameters };
}

test("delivery discovery reads committed billing notifications after the migration cutoff and suppresses unverified addresses", async () => {
  const fake = recordingPool();
  await createNotificationEmailDeliveryStore(fake.getPool).enqueueEligible(25);
  const sql = fake.statements[0] ?? "";
  assert.match(sql, /notification\.created_at>=settings\.enabled_from/u);
  assert.match(sql, /email_verified_at IS NOT NULL/u);
  assert.match(sql, /'suppressed'/u);
  assert.match(sql, /ON CONFLICT\(notification_id\) WHERE resend_of_delivery_id IS NULL DO NOTHING/u);
  assert.match(sql, /notification_type=ANY\(\$1::text\[\]\)/u);
  assert.ok((fake.parameters[0]?.[0] as string[]).includes("subscription_expiring_7_days"));
  assert.ok((fake.parameters[0]?.[0] as string[]).includes("subscription_expiring_1_day"));
});

test("delivery claims are concurrency safe and reclaim crashed worker leases", async () => {
  const fake = recordingPool();
  const jobs = await createNotificationEmailDeliveryStore(fake.getPool).claim(10, 5, 60_000);
  assert.equal(jobs[0]?.recipientEmail, "verified@example.test");
  assert.match(fake.statements.join("\n"), /FOR UPDATE OF delivery SKIP LOCKED/u);
  assert.match(fake.statements.join("\n"), /lease_expires_at<=clock_timestamp\(\)/u);
  assert.match(fake.statements.join("\n"), /email_verified_at IS NOT NULL/u);
  assert.match(fake.statements.join("\n"), /customer_notification_email_delivery_attempts/u);
  assert.match(fake.statements.join("\n"), /status='uncertain'/u);
  assert.match(fake.statements.join("\n"), /status='abandoned'/u);
  assert.match(fake.statements.join("\n"), /WORKER_STOPPED_BEFORE_SEND/u);
});

test("provider acceptance stores its message ID without claiming recipient delivery", async () => {
  const fake = fakeStore();
  const provider: NotificationEmailProvider = { async send(message) { assert.equal(message.to, job.recipientEmail); assert.match(message.html, /Habesha Sites/u); return { providerMessageId: "smtp-message-id" }; } };
  assert.deepEqual(await processNotificationEmailBatch({ store: fake.store, provider, appOrigin: "https://sites.example.test" }), { claimed: 1, accepted: 1, retrying: 0, failed: 0, uncertain: 0 });
  assert.deepEqual(fake.calls.find(call=>call.name==="sending"), { name: "sending", values: [job.id,job.attemptCount,60_000] });
  assert.deepEqual(fake.calls.at(-1), { name: "accepted", values: [job.id,job.attemptCount, "smtp-message-id"] });
});

test("an SMTP connection timeout known to precede acceptance is retried with bounded backoff", async () => {
  const fake = fakeStore();
  const provider: NotificationEmailProvider = { async send() { throw Object.assign(new Error("connect timeout"), { code: "ETIMEDOUT",command:"CONN" }); } };
  const now = () => 1_000_000;
  assert.deepEqual(await processNotificationEmailBatch({ store: fake.store, provider, appOrigin: "https://sites.example.test", now }), { claimed: 1, accepted: 0, retrying: 1, failed: 0, uncertain: 0 });
  assert.deepEqual(fake.calls.at(-1), { name: "retry", values: [job.id,job.attemptCount, "ETIMEDOUT", "SMTP failed before message acceptance could occur.", new Date(now() + 30_000)] });
  assert.equal(emailRetryDelayMs(12), 60 * 60_000);
});

test("an SMTP timeout without command evidence is uncertain and never retried automatically", async () => {
  const fake = fakeStore();
  const provider: NotificationEmailProvider = { async send() { throw Object.assign(new Error("socket timeout"), { code: "ETIMEDOUT" }); } };
  assert.deepEqual(await processNotificationEmailBatch({ store: fake.store, provider, appOrigin: "https://sites.example.test" }), { claimed: 1, accepted: 0, retrying: 0, failed: 0, uncertain: 1 });
  assert.deepEqual(fake.calls.at(-1), { name: "uncertain", values: [job.id,job.attemptCount, "ETIMEDOUT", "SMTP acceptance could not be confirmed; automatic retry is paused."] });
  assert.equal(fake.calls.some(call=>call.name==="retry"),false);
});

test("permanent recipient errors stop retrying and transient failures stop at the attempt limit", async () => {
  const permanent = fakeStore();
  const permanentProvider: NotificationEmailProvider = { async send() { throw Object.assign(new Error("550 rejected"), { responseCode: 550 }); } };
  await processNotificationEmailBatch({ store: permanent.store, provider: permanentProvider, appOrigin: "https://sites.example.test" });
  assert.deepEqual(permanent.calls.at(-1), { name: "failed", values: [job.id,job.attemptCount, "permanently_failed", "EMAIL_PROVIDER_ERROR", "SMTP permanently rejected the message or recipient.","permanent_failure"] });

  const exhausted = fakeStore([{ ...job, attemptCount: 5 }]);
  const timeout: NotificationEmailProvider = { async send() { throw Object.assign(new Error("temporary rejection"), { code: "ETIMEDOUT",responseCode:421 }); } };
  await processNotificationEmailBatch({ store: exhausted.store, provider: timeout, appOrigin: "https://sites.example.test" });
  assert.equal(exhausted.calls.at(-1)?.name, "failed");
  assert.equal(exhausted.calls.at(-1)?.values?.[2], "failed");
  assert.equal((exhausted.calls.at(-1)?.values?.[4] as string).includes("timeout"), false);
  assert.equal(exhausted.calls.at(-1)?.values?.[5],"retryable_failure");
});

test("no committed notification means there is no email job to send", async () => {
  const fake = fakeStore([]); let sent = 0;
  const provider: NotificationEmailProvider = { async send() { sent += 1; return {}; } };
  assert.deepEqual(await processNotificationEmailBatch({ store: fake.store, provider, appOrigin: "https://sites.example.test" }), { claimed: 0, accepted: 0, retrying: 0, failed: 0, uncertain: 0 });
  assert.equal(sent, 0);
});

test("provider errors distinguish explicit temporary and permanent SMTP responses from unknown outcomes",()=>{
  assert.equal(classifyEmailProviderFailure(Object.assign(new Error("temporary"),{responseCode:421})).outcome,"retryable_failure");
  assert.equal(classifyEmailProviderFailure(Object.assign(new Error("rejected"),{responseCode:550})).outcome,"permanent_failure");
  assert.equal(classifyEmailProviderFailure(Object.assign(new Error("socket reset"),{code:"ECONNRESET"})).outcome,"uncertain");
});

test("database acceptance-recording failure is not converted into a provider retry",async()=>{
  const fake=fakeStore();let sent=0;
  fake.store.markAccepted=async()=>{fake.calls.push({name:"acceptance_db_failed"});throw new Error("database unavailable after SMTP acceptance");};
  const provider:NotificationEmailProvider={async send(){sent++;return {providerMessageId:"accepted-by-smtp"};}};
  await assert.rejects(processNotificationEmailBatch({store:fake.store,provider,appOrigin:"https://sites.example.test"}),/database unavailable/u);
  assert.equal(sent,1);
  assert.deepEqual(fake.calls.at(-1),{name:"acceptance_db_failed"});
  assert.equal(fake.calls.some(call=>call.name==="retry"),false);
});
