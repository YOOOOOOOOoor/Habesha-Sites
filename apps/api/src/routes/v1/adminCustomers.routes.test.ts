import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { env } from "../../config/env.js";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import { createApp } from "../../app.js";

const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const customerId = "f389cc64-fab3-4fb2-9774-cd34e3cb9554";
const ownedSiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";
const memberSiteId = "40d65506-f22e-4714-a8b5-22cacd5336a4";
const secret = "A".repeat(43);
const csrf = createSessionCsrfToken({ id: "session-id", secretHash: createHash("sha256").update(secret).digest("hex") });
const now = new Date("2026-11-16T00:00:00.000Z");

function adminPool() {
  const queries: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      queries.push({ sql: sql.trim(), values });
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("WITH touched AS")) rows = [{ id: "session-id", secret_hash: createHash("sha256").update(secret).digest("hex"), expires_at: new Date(Date.now() + 60_000), user_id: adminId, email: "admin@example.test", display_name: "Platform Admin", platform_role: "admin", created_at: now, last_seen_at: now }];
      else if (sql.startsWith("SELECT u.id,u.email,u.display_name,u.is_active,u.created_at,a.plan_key") && sql.includes("member_website_count")) rows = [{ id: customerId, email: "owner@example.test", display_name: "Site Owner", is_active: false, created_at: now, plan_key: "legacy_free", plan_name: "Unpaid", acquisition_type: "admin_created", subscription_state: "awaiting_payment", trial_state: "active", activation_state: "invited", editing_access_enabled: false, website_count: 1, member_website_count: 1, website_slug: "cafe-one" }];
      else if (sql.startsWith("SELECT count(*)::text total FROM public.users")) rows = [{ total: "1" }];
      else if (sql.startsWith("SELECT u.id,u.email,u.display_name,u.is_active,u.created_at,a.plan_key")) rows = [{ id: customerId, email: "owner@example.test", display_name: "Site Owner", is_active: true, created_at: now, plan_key: "legacy_free", plan_name: "Unpaid", acquisition_type: "admin_created", subscription_state: "awaiting_payment", trial_state: "none", trial_started_at: null, trial_expires_at: null, editing_access_enabled: false, activation_state: "activated", assigned_at: null }];
      else if (sql.startsWith("SELECT w.id,w.slug,d.content->>'businessName'")) rows = [
        { id: ownedSiteId, slug: "cafe-one", business_name: "Cafe One", membership_role: "owner", status: "active", lifecycle_state: "active", publication_state: "published", expires_at: null, published_version_id: "published-version" },
        { id: memberSiteId, slug: "cafe-two", business_name: "Cafe Two", membership_role: "viewer", status: "suspended", lifecycle_state: "suspended", publication_state: "suspended", expires_at: null, published_version_id: null },
      ];
      else if (sql.startsWith("SELECT id,current_plan_key,requested_plan_key")) rows = [];
      else if (sql.startsWith("SELECT payment.id,payment.plan_change_request_id")) rows = [{ id: "d5f66d49-01d2-44c2-8dbc-d52aee9de617", plan_change_request_id: "1da9e62a-690b-4d84-a33c-a55ba8a2c226", plan_key: "basic", billing_period: "annual", transaction_reference: "BANK-REF-1234", method: "cbe", amount: "3000.00", currency: "ETB", status: "approved", submitted_at: now, reviewed_at: now, rejection_reason: null, reviewed_by: "Admin Reviewer" }];
      else if (sql.includes("customer_trial_audit_events") || sql.includes("customer_editing_access_audit_events") || sql.includes("admin_cash_payments") || sql.includes("customer_plan_assignment_events") || sql.includes("FROM public.activity_events ev")) rows = [];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { pool, queries };
}

async function listeningServer(pool: ManagedDatabasePool) {
  const server = createServer(createApp({ databasePoolProvider: () => pool }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { server, baseUrl: `http://127.0.0.1:${address.port}/api/v1/admin` };
}

test("admin customer list searches all memberships, filters server-side, and returns separate owner/member counts", async context => {
  const fake = adminPool();
  const { server, baseUrl } = await listeningServer(fake.pool);
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const response = await fetch(`${baseUrl}/customers?q=owner%40example.test&accountStatus=invited&subscriptionState=awaiting_payment&trialState=active&acquisitionType=admin_created&limit=10&offset=5`, { headers: { cookie: `habesha_session=${secret}` } });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { customers: Array<{ websiteCount: number; memberWebsiteCount: number; activationState: string }>; total: number; limit: number; offset: number } };
  assert.deepEqual(body.data.customers.map(({ websiteCount, memberWebsiteCount, activationState }) => ({ websiteCount, memberWebsiteCount, activationState })), [{ websiteCount: 1, memberWebsiteCount: 1, activationState: "invited" }]);
  assert.deepEqual({ total: body.data.total, limit: body.data.limit, offset: body.data.offset }, { total: 1, limit: 10, offset: 5 });
  const rowQuery = fake.queries.find(query => query.sql.includes("member_website_count"));
  assert.ok(rowQuery?.sql.includes("WHERE m.user_id=u.id AND (w.slug"), "search should include matching customer memberships");
  assert.ok(rowQuery?.sql.includes("WHEN $5='active' THEN u.is_active AND COALESCE(lc.activation_state,'')<>'invited'"));
  assert.deepEqual(rowQuery?.values?.slice(-2), [10, 5]);
  assert.equal(rowQuery?.values?.[4], "invited");
  assert.equal(rowQuery?.values?.[2], "awaiting_payment");
  assert.equal(rowQuery?.values?.[0], "owner@example.test");
  assert.equal(rowQuery?.values?.[3], "active");
  assert.equal(rowQuery?.values?.[1], "admin_created");
});

test("customer profile keeps owner and Viewer websites separate and preserves payment terms and activity data", async context => {
  const fake = adminPool();
  const { server, baseUrl } = await listeningServer(fake.pool);
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const response = await fetch(`${baseUrl}/customers/${customerId}`, { headers: { cookie: `habesha_session=${secret}` } });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { websites: Array<{ id: string; membershipRole: string; lifecycleState: string; planKey: string | null }>; payments: Array<{ billingPeriod: string; transactionReference: string; status: string }> } };
  assert.deepEqual(body.data.websites.map(({ id, membershipRole, lifecycleState, planKey }) => ({ id, membershipRole, lifecycleState, planKey })), [
    { id: ownedSiteId, membershipRole: "owner", lifecycleState: "active", planKey: "legacy_free" },
    { id: memberSiteId, membershipRole: "viewer", lifecycleState: "suspended", planKey: null },
  ]);
  assert.deepEqual(body.data.payments.map(({ billingPeriod, transactionReference, status }) => ({ billingPeriod, transactionReference, status })), [{ billingPeriod: "annual", transactionReference: "BANK-REF-1234", status: "approved" }]);
  assert.ok(fake.queries.some(query => query.sql.includes("membership.role='owner'")), "site-wide activity should be limited to websites this customer owns");
  assert.equal(fake.queries.some(query => /^(INSERT|UPDATE|DELETE|TRUNCATE)\b/iu.test(query.sql)), false);
});

test("obsolete combined customer-and-website admin endpoints are no longer exposed", async context => {
  const fake = adminPool();
  const { server, baseUrl } = await listeningServer(fake.pool);
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  for (const path of ["/customers/provision", `/customers/${customerId}/website`]) {
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { cookie: `habesha_session=${secret}`, origin: env.CORS_ORIGIN, "x-csrf-token": csrf, "content-type": "application/json" }, body: "{}" });
    assert.equal(response.status, 404, path);
  }
});
