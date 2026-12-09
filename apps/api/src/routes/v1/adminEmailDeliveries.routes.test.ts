import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import { env } from "../../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { createApp } from "../../app.js";

const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const customerId = "2f7f9c72-8393-4c0b-99a3-48f238c320ab";
const deliveryId = "ab2410a2-f24a-492f-98b3-69ecdc994561";
const resendId = "bc3d093a-0ea6-4ce2-94d7-3b0e69ebc5d2";
const sessionId = "35bd3bfb-6310-41e7-b7a0-324acda4eaa4";
const secret = "A".repeat(43);
const secretHash = createHash("sha256").update(secret).digest("hex");
const csrfToken = createSessionCsrfToken({ id: sessionId, secretHash });
const deliveryRow = { id: deliveryId, notification_id: "8f7bd6a8-6a03-43a4-a066-f240b2911aee", resend_of_delivery_id: null, user_id: customerId, display_name: "Customer Name", email: "customer@example.test", notification_type: "payment_submitted", status: "uncertain", created_at: new Date("2026-11-20T10:00:00Z"), attempt_count: 1, provider_message_id: null, last_error_code: "SMTP_OUTCOME_UNKNOWN", last_error_message: "raw secret=hidden", last_attempt_at: new Date("2026-11-20T10:01:00Z") };

function fixture(role: "admin" | "client" = "admin") {
  const queries: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      queries.push({ sql, values });
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("WITH touched AS")) rows = [{ id: sessionId, secret_hash: secretHash, expires_at: new Date(Date.now() + 60_000), created_at: new Date(), last_seen_at: new Date(), user_id: role === "admin" ? adminId : customerId, email: role === "admin" ? "admin@example.test" : "customer@example.test", display_name: role === "admin" ? "Platform Admin" : "Customer", platform_role: role, account_created_at: new Date() }];
      else if (sql.startsWith("SELECT count(*)::int AS total FROM public.customer_notification_email_deliveries")) rows = [{ total: 1 }];
      else if (sql.startsWith("SELECT delivery.id,delivery.notification_id")) rows = [{ ...deliveryRow, ...(sql.includes("delivery.resend_of_delivery_id=$1") ? { id: resendId, resend_of_delivery_id: deliveryId, status: "pending", last_error_code: null, last_attempt_at: null, attempt_count: 0 } : {}) }];
      else if (sql.startsWith("SELECT id,attempt_number,status")) rows = [{ id: "abca3c7d-d03b-4cb4-bd15-3e7e77b60157", attempt_number: 1, status: "uncertain", claimed_at: new Date("2026-11-20T10:00:00Z"), send_started_at: new Date("2026-11-20T10:00:30Z"), finished_at: new Date("2026-11-20T10:01:00Z"), provider_message_id: null, error_code: "SMTP_OUTCOME_UNKNOWN" }];
      else if (sql.startsWith("SELECT action.id")) rows = [{ id: "bc321d39-40d5-42f9-a40c-f792b3298ec1", admin_display_name: "Platform Admin", action: "left_uncertain", previous_status: "uncertain", resulting_status: "uncertain", reason: "Checked provider logs", evidence_reference: null, duplicate_risk_acknowledged: false, resend_delivery_id: null, occurred_at: new Date("2026-11-21T10:00:00Z") }];
      else if (sql.startsWith("SELECT id,status,resend_of_delivery_id")) rows = [{ id: deliveryId, status: "uncertain", resend_of_delivery_id: null }];
      else if (sql.startsWith("UPDATE public.customer_notification_email_deliveries SET status=$2")) rows = [{ id: deliveryId }];
      else if (sql.startsWith("INSERT INTO public.customer_notification_email_reconciliation_actions")) rows = [{ id: "bc321d39-40d5-42f9-a40c-f792b3298ec1" }];
      else if (sql.startsWith("INSERT INTO public.customer_notification_email_deliveries")) rows = [{ id: resendId }];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { pool, queries };
}

async function serve(pool: ManagedDatabasePool, context: test.TestContext) {
  const server = createServer(createApp({ databasePoolProvider: () => pool }));
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}/api/v1/admin/email-deliveries`;
}

test("email delivery administration requires an administrator session", async context => {
  const unauthenticated = await serve({ async connect() { throw new Error("Unauthenticated request connected to the database."); }, async end() {} } as ManagedDatabasePool, context);
  assert.equal((await fetch(unauthenticated)).status, 401);
  const customer = fixture("client");
  const customerUrl = await serve(customer.pool, context);
  const response = await fetch(customerUrl, { headers: { cookie: `habesha_session=${secret}` } });
  assert.equal(response.status, 403);
});

test("delivery overview filters, sorts and paginates while hiding raw provider diagnostics", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const response = await fetch(`${url}?status=uncertain&q=Customer&notificationType=payment_submitted&from=2026-11-01T00%3A00%3A00.000Z&to=2026-11-30T23%3A59%3A59.999Z&limit=10&offset=20`, { headers: { cookie: `habesha_session=${secret}` } });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { deliveries: Array<{ safeError: string | null; status: string }>; total: number; offset: number } };
  assert.equal(body.data.deliveries[0]?.status, "uncertain"); assert.equal(body.data.deliveries[0]?.safeError, "SMTP acceptance could not be confirmed. No automatic retry was made."); assert.equal(body.data.total, 1); assert.equal(body.data.offset, 20);
  const sql = fake.queries.find(query => query.sql.startsWith("SELECT delivery.id,delivery.notification_id"))?.sql ?? "";
  assert.match(sql, /ORDER BY delivery\.created_at DESC,delivery\.id DESC LIMIT \$6 OFFSET \$7/u);
  assert.ok(!JSON.stringify(body).includes("raw secret"));
});

test("delivery details include immutable attempt and administrator reconciliation history without notification content", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const response = await fetch(`${url}/${deliveryId}`, { headers: { cookie: `habesha_session=${secret}` } });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { attempts: unknown[]; reconciliationActions: Array<{ adminDisplayName: string }>; relatedResends: unknown[] } };
  assert.equal(body.data.attempts.length, 1); assert.equal(body.data.reconciliationActions[0]?.adminDisplayName, "Platform Admin"); assert.equal(body.data.relatedResends.length, 1);
  assert.equal(fake.queries.some(query => /SELECT .*notification\.message/u.test(query.sql)), false);
});

test("state-changing operations require CSRF and reconciliation records administrator attribution", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const missingCsrf = await fetch(`${url}/${deliveryId}/reconciliation`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ decision: "left_uncertain", reason: "Reviewed provider status" }) });
  assert.equal(missingCsrf.status, 403);
  const response = await fetch(`${url}/${deliveryId}/reconciliation`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ decision: "confirmed_accepted", reason: "Provider log confirms SMTP acceptance", evidenceReference: "MAIL-LOG-481" }) });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { status: string; resendDeliveryId: string | null } };
  assert.equal(body.data.status, "accepted"); assert.equal(body.data.resendDeliveryId, null);
  const audit = fake.queries.find(query => query.sql.startsWith("INSERT INTO public.customer_notification_email_reconciliation_actions"));
  assert.equal(audit?.values?.[1], adminId); assert.equal(audit?.values?.[2], "confirmed_accepted"); assert.equal(audit?.values?.[4], "Provider log confirms SMTP acceptance");
  assert.equal(fake.queries.some(query => query.sql.includes("delivered")), false);
});

test("still-unknown outcome stays uncertain and is audited without mutating delivery status", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const response = await fetch(`${url}/${deliveryId}/reconciliation`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ decision: "left_uncertain", reason: "Provider logs are not available" }) });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { status: string } }; assert.equal(body.data.status, "uncertain");
  assert.equal(fake.queries.some(query => query.sql.startsWith("UPDATE public.customer_notification_email_deliveries SET status=$2")), false);
  const audit = fake.queries.find(query => query.sql.startsWith("INSERT INTO public.customer_notification_email_reconciliation_actions"));
  assert.equal(audit?.values?.[1], adminId); assert.equal(audit?.values?.[2], "left_uncertain");
});

test("confirmed not accepted uses failed status and retains the uncertain attempt", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const response = await fetch(`${url}/${deliveryId}/reconciliation`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ decision: "confirmed_not_accepted", reason: "Provider log records rejection", evidenceReference: "MAIL-LOG-482" }) });
  assert.equal(response.status, 200);
  const update = fake.queries.find(query => query.sql.startsWith("UPDATE public.customer_notification_email_deliveries SET status=$2"));
  assert.equal(update?.values?.[1], "failed");
  assert.equal(fake.queries.some(query => query.sql.includes("DELETE FROM public.customer_notification_email_delivery_attempts")), false);
});

test("reconciliation validation requires reason and external evidence for confirmed decisions", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const missingReason = await fetch(`${url}/${deliveryId}/reconciliation`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ decision: "confirmed_not_accepted", reason: " ", evidenceReference: "MAIL-LOG-482" }) });
  assert.equal(missingReason.status, 400);
  const missingEvidence = await fetch(`${url}/${deliveryId}/reconciliation`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ decision: "confirmed_not_accepted", reason: "Provider log confirms rejection" }) });
  assert.equal(missingEvidence.status, 400);
});

test("resend requires an explicit risk acknowledgement and creates a linked operation", async context => {
  const fake = fixture(); const url = await serve(fake.pool, context);
  const rejected = await fetch(`${url}/${deliveryId}/resend`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ reason: "Customer asked for another copy", acknowledgeDuplicateRisk: false }) });
  assert.equal(rejected.status, 400);
  const response = await fetch(`${url}/${deliveryId}/resend`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ reason: "External records showed no acceptance", acknowledgeDuplicateRisk: true }) });
  assert.equal(response.status, 201);
  const body = await response.json() as { data: { deliveryId: string; status: string; resendDeliveryId: string } };
  assert.equal(body.data.deliveryId, deliveryId); assert.equal(body.data.status, "uncertain"); assert.equal(body.data.resendDeliveryId, resendId);
  const insert = fake.queries.find(query => query.sql.startsWith("INSERT INTO public.customer_notification_email_deliveries"));
  assert.match(insert?.sql ?? "", /resend_of_delivery_id/u); assert.equal(fake.queries.some(query => query.sql.startsWith("UPDATE public.customer_notification_email_deliveries SET")), false);
  const audit = fake.queries.find(query => query.sql.startsWith("INSERT INTO public.customer_notification_email_reconciliation_actions"));
  assert.equal(audit?.values?.[1], resendId); assert.equal(audit?.values?.[2], adminId); assert.equal(audit?.values?.[4], true);
});
