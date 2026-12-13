import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import type { OwnerInvitationMailer } from "./ownerInvitationMailer.js";
import { acceptWebsiteOwnerInvitationForExistingCustomer, acceptWebsiteOwnerInvitationForNewCustomer, createWebsiteOwnerInvitation, listWebsiteOwnerInvitationState } from "./ownerInvitationService.js";

const websiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";
const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const invitationId = "00000000-0000-4000-8000-000000000010";
const customerId = "f389cc64-fab3-4fb2-9774-cd34e3cb9554";
const token = "A".repeat(43);
const instant = new Date("2026-11-12T00:00:00.000Z");

function poolFor(options: { assigned?: boolean; account?: boolean } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql: sql.trim(), values });
      let rows: Record<string, unknown>[] = [];
      let rowCount = 0;
      if (sql.startsWith("SELECT site.id,site.slug,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') business_name")) {
        rows = [{ id: websiteId, slug: "luna-cafe", business_name: "Luna Cafe", status: "active", accepting_invites: true }];
      } else if (sql.includes("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner'")) {
        rows = options.assigned ? [{ user_id: adminId }] : [];
      } else if (sql.startsWith("SELECT id FROM public.website_owner_invitations WHERE website_id=$1 AND status='pending'")) {
        rows = [];
      } else if (sql.startsWith("SELECT platform_role,is_active FROM public.users")) {
        rows = options.account ? [{ platform_role: "client", is_active: true }] : [];
      } else if (sql.includes("INSERT INTO public.website_owner_invitations")) {
        rows = [{ id: invitationId, website_id: websiteId, email_normalized: values?.[3], invited_display_name: values?.[2], status: "pending", created_at: instant, expires_at: new Date(instant.getTime() + 7 * 86400000), accepted_at: null, accepted_by_user_id: null }];
        rowCount = 1;
      }
      if (sql === "COMMIT" || sql.startsWith("INSERT INTO public.activity_events")) rowCount = 1;
      return { rows, rowCount } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { getPool: () => pool, calls };
}

function ownershipListPool() {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql: sql.trim(), values });
      let rows: Record<string, unknown>[] = [];
      let rowCount = 0;
      if (sql.startsWith("SELECT site.id,site.slug,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') business_name")) rows = [{ id: websiteId, slug: "luna-cafe", business_name: "Luna Cafe", status: "active", accepting_invites: true }];
      else if (sql.startsWith("SELECT member.user_id customer_id")) rows = [{ customer_id: customerId, display_name: "Luna Owner", email: "owner@example.test", assigned_at: instant }];
      else if (sql.startsWith("SELECT id,email_normalized,invited_display_name,status,created_at,expires_at,accepted_at,accepted_by_user_id")) rows = [];
      if (sql === "COMMIT") rowCount = 1;
      return { rows, rowCount } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { getPool: () => pool, calls };
}

function acceptancePool(options: { email?: string; status?: string; unexpired?: boolean; assigned?: boolean; role?: string } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql: sql.trim(), values });
      let rows: Record<string, unknown>[] = [];
      let rowCount = 0;
      if (sql.startsWith("SELECT website_id FROM public.website_owner_invitations WHERE token_hash=$1")) rows = [{ website_id: websiteId }];
      else if (sql.startsWith("SELECT site.id,site.slug,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') business_name")) rows = [{ id: websiteId, slug: "luna-cafe", business_name: "Luna Cafe", status: "active", accepting_invites: true }];
      else if (sql.includes("SELECT id,website_id,email_normalized,invited_display_name,token_hash,status,created_at,expires_at,accepted_at,accepted_by_user_id")) rows = [{ id: invitationId, website_id: websiteId, email_normalized: "owner@example.test", invited_display_name: "Luna Owner", token_hash: "0".repeat(64), status: options.status ?? "pending", created_at: instant, expires_at: new Date(instant.getTime() + 7 * 86400000), accepted_at: null, accepted_by_user_id: null, unexpired: options.unexpired ?? true }];
      else if (sql.includes("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner'")) rows = options.assigned ? [{ user_id: customerId }] : [];
      else if (sql.startsWith("SELECT id,email,platform_role,is_active FROM public.users WHERE id=$1")) rows = [{ id: customerId, email: options.email ?? "owner@example.test", platform_role: options.role ?? "client", is_active: true }];
      else if (sql.startsWith("SELECT id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2")) rows = [];
      else if (sql.startsWith("SELECT id FROM public.users WHERE lower(btrim(email))=$1")) rows = [];
      else if (sql.startsWith("INSERT INTO public.users")) rows = [{ id: customerId, email: "owner@example.test", display_name: "New Owner", created_at: instant }];
      else if (sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments")) rows = [{ plan_key: "legacy_free" }];
      else if (sql.startsWith("INSERT INTO public.website_memberships")) rowCount = 1;
      else if (sql.startsWith("UPDATE public.website_owner_invitations SET status='accepted'")) rowCount = 1;
      else if (sql.startsWith("UPDATE public.customer_lifecycles")) rowCount = 1;
      else if (sql === "COMMIT" || sql.startsWith("INSERT INTO public.activity_events") || sql.startsWith("INSERT INTO public.customer_activation_audit_events") || sql.startsWith("INSERT INTO public.customer_notifications")) rowCount = 1;
      return { rows, rowCount } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { getPool: () => pool, calls };
}

test("admin invite creates a 72-hour hashed invitation without creating an account or Owner membership", async () => {
  const fake = poolFor();
  const mailer: OwnerInvitationMailer = { configured: false, async sendInvitation() { assert.fail("Unconfigured mailer must not send."); } };
  const result = await createWebsiteOwnerInvitation(websiteId, { displayName: "  Luna Owner  ", email: " Owner@Example.Test " }, adminId, mailer, "https://habesha.test", fake.getPool);

  assert.equal(result.delivery, "manual_share");
  assert.equal(result.invitation.email, "owner@example.test");
  assert.equal(result.invitation.displayName, "Luna Owner");
  assert.equal(result.invitationUrl, `https://habesha.test/customer/owner-invitations#${new URL(result.invitationUrl!).hash.slice(1)}`);
  const token = new URL(result.invitationUrl!).hash.slice(1);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
  const insert = fake.calls.find(call => call.sql.includes("INSERT INTO public.website_owner_invitations"));
  assert.equal(insert?.values?.[3], "owner@example.test");
  assert.equal(insert?.values?.[4], createHash("sha256").update(token).digest("hex"));
  assert.notEqual(insert?.values?.[4], token);
  // Since 0083 the link is recoverable: only AES-GCM ciphertext is stored beside the hash, and the lifetime is 72 hours.
  assert.ok(Buffer.isBuffer(insert?.values?.[5]) && !(insert?.values?.[5] as Buffer).toString("utf8").includes(token));
  assert.equal(insert?.values?.[9], 72);
  assert.equal(fake.calls.some(call => call.sql.startsWith("INSERT INTO public.users")), false);
  assert.equal(fake.calls.some(call => call.sql.startsWith("INSERT INTO public.website_memberships")), false);
  const event = fake.calls.find(call => call.sql.startsWith("INSERT INTO public.activity_events"));
  assert.equal(event?.values?.[3], "website.owner_invitation_created");
  assert.equal(JSON.stringify(event?.values).includes(token), false);
});

test("Owner section query lists the assigned customer using a PostgreSQL-safe users alias", async () => {
  const fake = ownershipListPool();
  const result = await listWebsiteOwnerInvitationState(websiteId, fake.getPool);
  assert.deepEqual(result.assignment, { customerId, displayName: "Luna Owner", email: "owner@example.test", assignedAt: instant.toISOString() });
  assert.deepEqual(result.invitations, []);
  const query = fake.calls.find(call => call.sql.startsWith("SELECT member.user_id customer_id"))?.sql ?? "";
  assert.match(query, /JOIN public\.users AS customer_user ON customer_user\.id=member\.user_id/u);
  assert.doesNotMatch(query, /\buser\b/iu);
});

test("new customer acceptance creates the unpaid account and Owner assignment in one transaction", async () => {
  const fake = acceptancePool();
  const result = await acceptWebsiteOwnerInvitationForNewCustomer({ token, password: "correct horse battery staple", confirmPassword: "correct horse battery staple" }, fake.getPool);
  assert.equal(result.customer.email, "owner@example.test");
  assert.equal(result.websiteId, websiteId);
  assert.ok(fake.calls.some(call => call.sql.startsWith("UPDATE public.customer_lifecycles") && String(call.values?.[0]) === customerId));
  assert.ok(fake.calls.some(call => call.sql.startsWith("INSERT INTO public.website_memberships") && call.sql.includes("'owner'")));
  const accountInsert = fake.calls.find(call => call.sql.startsWith("INSERT INTO public.users"));
  assert.equal(accountInsert?.values?.[3], "Luna Owner", "the invitation record, not client input, supplies the account name");
  assert.ok(fake.calls.some(call => call.sql.startsWith("UPDATE public.website_owner_invitations SET status='accepted'")));
  const notification = fake.calls.find(call => call.sql.startsWith("INSERT INTO public.customer_notifications"));
  assert.equal(notification?.values?.[1], "account_activation");
  assert.ok(fake.calls.some(call => call.sql.startsWith("COMMIT")));
  assert.equal(fake.calls.some(call => /INSERT INTO public\.(subscriptions|payments)|UPDATE public\.websites SET[^\n]*published/u.test(call.sql)), false);
  assert.equal(fake.calls.some(call => call.sql.includes("trial_state='active'")), false);
});

test("existing customer acceptance requires the matching authenticated account and rejects invalid invite states", async () => {
  const matching = acceptancePool({ email: " Owner@Example.Test " });
  assert.deepEqual(await acceptWebsiteOwnerInvitationForExistingCustomer(token, customerId, matching.getPool), { websiteId, websiteName: "Luna Cafe", accepted: true });
  assert.ok(matching.calls.some(call => call.sql.startsWith("INSERT INTO public.website_memberships")));
  assert.equal(matching.calls.some(call => call.sql.startsWith("UPDATE public.users")), false);

  for (const options of [{ email: "other@example.test" }, { status: "revoked" }, { status: "accepted" }, { unexpired: false }, { assigned: true }, { role: "admin" }]) {
    const fake = acceptancePool(options);
    await assert.rejects(acceptWebsiteOwnerInvitationForExistingCustomer(token, customerId, fake.getPool));
    assert.equal(fake.calls.some(call => call.sql.startsWith("INSERT INTO public.website_memberships")), false);
  }
});
