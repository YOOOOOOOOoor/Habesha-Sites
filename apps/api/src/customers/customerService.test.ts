import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { assertCustomerWebsiteEntitlement, buildCustomerWebsiteAccess, getCustomerDashboard, getCustomerOnboarding, markCustomerOnboardingComplete, saveCustomerOnboarding, updateCustomerAccount, type DashboardWebsiteAccessRow } from "./customerService.js";

const customerId = "fa23bc30-16a3-4888-93c7-c89d62b4f518";
const websiteId = "d0450129-69a2-437e-9e22-2d2656a4d22d";
const time = new Date("2026-11-11T12:00:00.000Z");

function accessFixture(overrides: Partial<DashboardWebsiteAccessRow> = {}): DashboardWebsiteAccessRow {
  return {
    owner_id: customerId, owner_account_active: true, owner_acquisition_type: "self_service", owner_subscription_state: "active", owner_subscription_expires_at: null, owner_grace_ends_at: null,
    owner_trial_state: "none", owner_trial_expires_at: null, owner_editing_access_enabled: false, owner_public_lifecycle_accessible: true,
    owner_paid_active: true, owner_paid_grace: false, owner_trial_active: false, owner_trial_expired: false, website_expired: false,
    website_lifecycle_suspended: false, status: "active", expires_at: null, published: true, membership_role: "owner", ...overrides,
  };
}

function fakePool(handler: (sql: string, values?: unknown[]) => Record<string, unknown>[] = () => []) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      const rows = handler(sql, values);
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { calls, getPool: () => pool };
}

test("Free and Basic entitlements enforce one owned website and Premium supports multiple", async () => {
  for (const planKey of ["free", "basic"] as const) {
    const fake = fakePool((sql) => {
      if (sql.includes("customer_plan_assignments")) return [{ plan_key: planKey, display_name: planKey }];
      if (sql.includes("customer_subscriptions subscription")) return [];
      if (sql.includes("customer_plan_entitlements")) return PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? 1 : valueType === "boolean" ? false : null }));
      if (sql.includes("customer_plan_entitlement_overrides")) return [];
      if (sql.includes("owned_count")) return [{ owned_count: 1 }];
      return [];
    });
    const client = await fake.getPool().connect();
    await assert.rejects(assertCustomerWebsiteEntitlement(client, customerId), { code: "WEBSITE_LIMIT_REACHED" });
    const usageQuery = fake.calls.find(({ sql }) => sql.includes("owned_count"));
    assert.match(usageQuery!.sql, /role = 'owner'/u);
    assert.deepEqual(usageQuery!.values, [customerId]);
  }

  const premium = fakePool((sql) => {
    if (sql.includes("customer_plan_assignments")) return [{ plan_key: "premium", display_name: "Premium" }];
    if (sql.includes("customer_subscriptions subscription")) return [];
    if (sql.includes("customer_plan_entitlements")) return PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? null : valueType === "boolean" ? true : null }));
    if (sql.includes("customer_plan_entitlement_overrides")) return [];
    if (sql.includes("owned_count")) return [{ owned_count: 12 }];
    return [];
  });
  const client = await premium.getPool().connect();
  await assertCustomerWebsiteEntitlement(client, customerId);
  assert.deepEqual(premium.calls.map(({ sql }) => {
    if (sql.includes("customer_plan_assignments")) return "assigned plan";
    if (sql.includes("customer_subscriptions subscription")) return "canonical period snapshot";
    if (sql.includes("customer_plan_configuration_versions")) return "active trial configuration snapshot lookup";
    if (sql.includes("customer_plan_entitlements")) return "legacy configured features fallback";
    if (sql.includes("customer_plan_entitlement_overrides")) return "active customer overrides";
    if (sql.includes("owned_count")) return "owner website usage";
    return "unexpected query";
  }), ["assigned plan", "canonical period snapshot", "active trial configuration snapshot lookup", "legacy configured features fallback", "active customer overrides", "owner website usage"]);
  assert.deepEqual(premium.calls.find(({ sql }) => sql.includes("customer_plan_entitlements"))?.values, ["premium"]);
  assert.deepEqual(premium.calls.find(({ sql }) => sql.includes("customer_plan_entitlement_overrides"))?.values, ["premium", customerId]);
  const ownerUsage = premium.calls.find(({ sql }) => sql.includes("owned_count"))!;
  assert.match(ownerUsage.sql, /role = 'owner'/u);
  assert.deepEqual(ownerUsage.values, [customerId]);

  const missing = fakePool();
  const missingClient = await missing.getPool().connect();
  await assert.rejects(assertCustomerWebsiteEntitlement(missingClient, customerId), { code: "ENTITLEMENT_UNAVAILABLE" });
});

test("website creation checks below, at, and above the centrally resolved effective limit", async () => {
  const check = async (input: { planKey: string; planLimit: number | null; owned: number; customerOverride?: number; expiredOverride?: boolean }) => {
    const fake = fakePool((sql) => {
      if (sql.includes("customer_plan_assignments")) return [{ plan_key: input.planKey, display_name: input.planKey }];
      if (sql.includes("customer_subscriptions subscription")) return [];
      if (sql.includes("customer_plan_entitlements")) return PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? input.planLimit : valueType === "boolean" ? false : null }));
      if (sql.includes("customer_plan_entitlement_overrides")) {
        if (input.customerOverride !== undefined) return [{ feature_key: "website_limit", value: input.customerOverride, customer_user_id: customerId }];
        if (input.expiredOverride) return sql.includes("expires_at > transaction_timestamp()") ? [] : [{ feature_key: "website_limit", value: 3, customer_user_id: customerId }];
        return [];
      }
      if (sql.includes("owned_count")) return [{ owned_count: input.owned }];
      return [];
    });
    const client = await fake.getPool().connect();
    return { fake, check: assertCustomerWebsiteEntitlement(client, customerId) };
  };

  const below = await check({ planKey: "basic", planLimit: 2, owned: 1 });
  await below.check;
  const at = await check({ planKey: "basic", planLimit: 2, owned: 2 });
  await assert.rejects(at.check, { code: "WEBSITE_LIMIT_REACHED" });
  const above = await check({ planKey: "basic", planLimit: 2, owned: 3 });
  await assert.rejects(above.check, { code: "WEBSITE_LIMIT_REACHED" });

  const differentPlan = await check({ planKey: "premium", planLimit: 4, owned: 3 });
  await differentPlan.check;
  const raisedByCustomerOverride = await check({ planKey: "basic", planLimit: 1, owned: 2, customerOverride: 3 });
  await raisedByCustomerOverride.check;
  const overrideQuery = raisedByCustomerOverride.fake.calls.find(({ sql }) => sql.includes("customer_plan_entitlement_overrides"));
  assert.match(overrideQuery!.sql, /expires_at > transaction_timestamp\(\)/u);
  assert.match(overrideQuery!.sql, /customer_user_id = \$2/u);

  const expiredOverride = await check({ planKey: "basic", planLimit: 1, owned: 1, expiredOverride: true });
  await assert.rejects(expiredOverride.check, { code: "WEBSITE_LIMIT_REACHED" });
  assert.match(expiredOverride.fake.calls.find(({ sql }) => sql.includes("customer_plan_entitlement_overrides"))!.sql, /expires_at > transaction_timestamp\(\)/u);
});

test("website usage counts every owner membership regardless of website status or expiry", async () => {
  const fake = fakePool((sql) => {
    if (sql.includes("customer_plan_assignments")) return [{ plan_key: "basic", display_name: "Basic" }];
    if (sql.includes("customer_subscriptions subscription")) return [];
    if (sql.includes("customer_plan_entitlements")) return PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? 1 : valueType === "boolean" ? false : null }));
    if (sql.includes("customer_plan_entitlement_overrides")) return [];
    if (sql.includes("owned_count")) return [{ owned_count: 1 }];
    return [];
  });
  const client = await fake.getPool().connect();
  await assert.rejects(assertCustomerWebsiteEntitlement(client, customerId), { code: "WEBSITE_LIMIT_REACHED" });
  const usageQuery = fake.calls.find(({ sql }) => sql.includes("owned_count"))!;
  assert.match(usageQuery.sql, /FROM public\.website_memberships WHERE user_id = \$1 AND role = 'owner'/u);
  assert.doesNotMatch(usageQuery.sql, /JOIN public\.websites|status|expires_at/u);
});

test("onboarding state is restored from the authenticated customer row and recognizes an existing owner website", async () => {
  const fake = fakePool((sql) => sql.includes("FROM public.users AS customer") ? [{ onboarding_step: 3, onboarding_data: { businessName: "Luna Cafe", businessType: "cafe", description: "Coffee", slug: "luna-cafe" }, onboarding_status: "pending", has_website: true }] : []);
  const state = await getCustomerOnboarding(customerId, fake.getPool);
  assert.equal(state.step, 3);
  assert.equal(state.data.businessName, "Luna Cafe");
  assert.equal(state.hasWebsite, true);
  assert.equal(state.complete, true);
  assert.deepEqual(fake.calls[0]!.values, [customerId]);
});

test("saved onboarding progress merges validated fields and never accepts a completion flag", async () => {
  const fake = fakePool((sql) => sql.startsWith("UPDATE public.users") ? [{ id: customerId }] : []);
  await saveCustomerOnboarding(customerId, { step: 2, data: { businessName: "Luna Cafe", businessType: "cafe" } }, fake.getPool);
  assert.match(fake.calls[0]!.sql, /onboarding_data = onboarding_data \|\| \$3::jsonb/u);
  assert.match(fake.calls[0]!.sql, /onboarding_status = 'pending'/u);
  assert.deepEqual(fake.calls[0]!.values, [customerId, 2, JSON.stringify({ businessName: "Luna Cafe", businessType: "cafe" })]);
});

test("customer account update changes only the active customer's display name", async () => {
  const fake = fakePool((sql) => sql.startsWith("UPDATE public.users SET display_name") ? [{ id: customerId, email: "luna@example.test", display_name: "Luna Cafe", platform_role: "client", created_at: time }] : []);
  const customer = await updateCustomerAccount(customerId, { displayName: " Luna Cafe " }, fake.getPool);
  assert.equal(customer.displayName, "Luna Cafe");
  assert.equal(customer.email, "luna@example.test");
  assert.match(fake.calls[0]!.sql, /platform_role = 'client' AND is_active = true/u);
  assert.deepEqual(fake.calls[0]!.values, [customerId, "Luna Cafe"]);
  await assert.rejects(updateCustomerAccount(customerId, { email: "other@example.test" }, fake.getPool));
});

test("dashboard returns membership roles and server-sourced owner usage/publication state", async () => {
  const fake = fakePool((sql) => {
    if (sql.startsWith("SELECT acquisition_type")) return [{ acquisition_type:"self_service",subscription_state:"active",subscription_started_at:time,subscription_expires_at:null,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:false,subscription_grace_ended:false,account_active:true,editing_access_enabled:false }];
    if (sql.includes("FROM public.users AS customer")) return [{ display_name: "Luna", email: "luna@example.test", onboarding_status: "complete", owner_website_count: 1 }];
    if (sql.includes("customer_plan_assignments")) return [{ plan_key: "free", display_name: "Free" }];
    if (sql.includes("customer_plan_entitlements")) return PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? 1 : valueType === "boolean" ? false : null }));
    if (sql.includes("customer_plan_entitlement_overrides")) return [];
    if (sql.includes("FROM public.website_memberships AS membership")) return [{
      id: websiteId, slug: "luna-cafe", membership_role: "owner", business_name: "Luna Cafe", catalog_template_id: "cafe-urban", status: "active", lifecycle_state: "active",
      expires_at: null, created_at: time, updated_at: time, revision: 1, published: false, published_at: null,
      ...accessFixture({ published: false }),
    }];
    return [];
  });
  const result = await getCustomerDashboard(customerId, fake.getPool);
  assert.equal(fake.calls.some(({ sql }) => /UPDATE\s+public\.websites[\s\S]*expires_at/iu.test(sql)), false);
  assert.equal(result.plan.key, "free");
  assert.deepEqual(result.websiteUsage, { used: 1, limit: 1, canCreate: false });
  assert.equal(result.websites[0]?.published, false);
  assert.equal(result.websites[0]?.access.account.status, "paid_active");
  assert.equal(result.websites[0]?.access.website.status, "unpublished");
  assert.equal(result.websites[0]?.access.editing.available, true);
  assert.equal(result.websites[0]?.access.publishing.available, true);
  const listQuery = fake.calls.find(({ sql }) => sql.includes("FROM public.website_memberships AS membership"))!;
  assert.match(listQuery.sql, /membership\.role AS membership_role/u);
  assert.match(listQuery.sql, /LEFT JOIN public\.website_memberships AS owner ON owner\.website_id=site\.id AND owner\.role='owner'/u);
  assert.match(listQuery.sql, /interval '168 hours'/u);
  assert.match(listQuery.sql, /owner_public_lifecycle_accessible/u);
  assert.match(listQuery.sql, /WHERE membership\.user_id = \$1 AND owner_account\.is_active = true/u);
  assert.doesNotMatch(listQuery.sql, /created_by_user_id/u);
  // An unpublished draft still shows its design on the website card: the draft's template comes first.
  assert.match(listQuery.sql, /COALESCE\(draft\.catalog_template_id, version\.catalog_template_id\) AS catalog_template_id/u);
  assert.equal(result.websites[0]?.catalogTemplateId, "cafe-urban");
  assert.deepEqual(listQuery.values, [customerId]);
});

test("website access projection preserves the grace block and makes post-grace access read-only", () => {
  const active = buildCustomerWebsiteAccess(accessFixture({ owner_subscription_expires_at: new Date("2026-12-01T00:00:00.000Z") }));
  assert.equal(active.account.status, "paid_active"); assert.equal(active.website.status, "publicly_accessible");
  assert.deepEqual(active.editing, { available: true, reason: "available" }); assert.deepEqual(active.publishing, { available: true, reason: "available" });

  const grace = buildCustomerWebsiteAccess(accessFixture({ owner_subscription_state: "grace", owner_subscription_expires_at: new Date("2026-11-10T00:00:00.000Z"), owner_grace_ends_at: new Date("2026-11-17T00:00:00.000Z"), owner_paid_active: false, owner_paid_grace: true }));
  assert.equal(grace.account.status, "paid_grace"); assert.equal(grace.website.status, "publicly_accessible");
  assert.equal(grace.account.graceEndsAt, "2026-11-17T00:00:00.000Z");
  assert.deepEqual(grace.editing, { available: false, reason: "paid_grace" }); assert.deepEqual(grace.publishing, { available: false, reason: "paid_grace" });

  const expired = buildCustomerWebsiteAccess(accessFixture({ owner_subscription_state: "expired", owner_subscription_expires_at: new Date("2026-11-01T00:00:00.000Z"), owner_paid_active: false, owner_public_lifecycle_accessible: false, status: "active", website_lifecycle_suspended: false }));
  assert.equal(expired.account.status, "paid_expired"); assert.equal(expired.website.status, "account_restricted");
  // Current rule: writes need an active paid subscription or a live trial, so an expired paid account is read-only.
  assert.deepEqual(expired.editing, { available: false, reason: "subscription_inactive" });
  assert.deepEqual(expired.publishing, { available: false, reason: "subscription_inactive" });
});

test("website access projection distinguishes active and expired trial without paid grace", () => {
  const active = buildCustomerWebsiteAccess(accessFixture({ owner_acquisition_type: "admin_created", owner_subscription_state: "awaiting_payment", owner_paid_active: false, owner_trial_state: "active", owner_trial_expires_at: new Date("2026-11-20T00:00:00.000Z"), owner_trial_active: true }));
  assert.equal(active.account.status, "trial_active"); assert.equal(active.website.status, "publicly_accessible");
  assert.equal(active.editing.available, true); assert.equal(active.publishing.available, true);
  const expired = buildCustomerWebsiteAccess(accessFixture({ owner_acquisition_type: "admin_created", owner_subscription_state: "awaiting_payment", owner_paid_active: false, owner_trial_state: "expired", owner_trial_expires_at: new Date("2026-11-10T00:00:00.000Z"), owner_trial_active: false, owner_trial_expired: true, owner_public_lifecycle_accessible: false }));
  assert.equal(expired.account.status, "trial_expired"); assert.equal(expired.website.status, "account_restricted");
  assert.equal(expired.editing.available, false, "administrator-created accounts remain view-only after an expired trial");
  assert.equal(expired.publishing.available, false, "unpaid draft editing does not enable publication");
  assert.equal(expired.publishing.reason, "trial_expired");
  const unpaidSelfService = buildCustomerWebsiteAccess(accessFixture({ owner_acquisition_type: "self_service", owner_subscription_state: "awaiting_payment", owner_paid_active: false, owner_trial_state: "none", owner_trial_active: false, owner_public_lifecycle_accessible: false }));
  // Product rule: a self-registered customer builds their draft for free; paying is what publishes it.
  assert.deepEqual(unpaidSelfService.editing, { available: true, reason: "available" }, "unpaid self-service customers can edit their draft");
  assert.equal(unpaidSelfService.publishing.available, false, "publishing still needs a paid subscription or a trial");
  const adminCreatedUnpaid = buildCustomerWebsiteAccess(accessFixture({ owner_acquisition_type: "admin_created", owner_subscription_state: "awaiting_payment", owner_paid_active: false, owner_trial_state: "none", owner_trial_active: false, owner_public_lifecycle_accessible: false }));
  assert.equal(adminCreatedUnpaid.editing.available, false, "administrator-created accounts keep their own rules");
  const paidExpired = buildCustomerWebsiteAccess(accessFixture({ owner_acquisition_type: "self_service", owner_subscription_state: "expired", owner_paid_active: false, owner_trial_state: "none", owner_trial_active: false, owner_public_lifecycle_accessible: false }));
  assert.equal(paidExpired.account.status, "paid_expired");
  assert.equal(paidExpired.editing.available, false, "expired paid customers are read-only until they renew");
  assert.equal(paidExpired.publishing.available, false);
});

test("website access projection distinguishes account suspension and website-level restrictions", () => {
  const accountSuspended = buildCustomerWebsiteAccess(accessFixture({ owner_account_active: false, owner_public_lifecycle_accessible: false }));
  assert.equal(accountSuspended.account.status, "account_suspended"); assert.equal(accountSuspended.website.status, "account_restricted");
  assert.equal(accountSuspended.editing.reason, "account_suspended"); assert.equal(accountSuspended.publishing.reason, "account_suspended");
  const adminSuspended = buildCustomerWebsiteAccess(accessFixture({ status: "suspended", website_lifecycle_suspended: false }));
  assert.equal(adminSuspended.website.status, "administrator_suspended"); assert.equal(adminSuspended.account.status, "paid_active");
  const websiteExpired = buildCustomerWebsiteAccess(accessFixture({ website_expired: true, expires_at: new Date("2026-11-10T00:00:00.000Z") }));
  assert.equal(websiteExpired.website.status, "website_expired"); assert.equal(websiteExpired.website.expiresAt, "2026-11-10T00:00:00.000Z");
  assert.equal(websiteExpired.editing.available, true, "private draft access does not change public website eligibility");
  assert.equal(websiteExpired.website.status === "publicly_accessible", false);
  const suspendedSite = buildCustomerWebsiteAccess(accessFixture({ status: "suspended", website_lifecycle_suspended: false }));
  assert.equal(suspendedSite.website.status, "administrator_suspended");
  assert.equal(suspendedSite.website.status === "publicly_accessible", false, "private draft preview does not override website suspension");
  const unpublished = buildCustomerWebsiteAccess(accessFixture({ published: false }));
  assert.equal(unpublished.website.status, "unpublished");
});

test("website capabilities respect actual membership and ownerless websites", () => {
  const editor = buildCustomerWebsiteAccess(accessFixture({ membership_role: "editor" }));
  assert.equal(editor.editing.available, true); assert.equal(editor.publishing.available, false); assert.equal(editor.publishing.reason, "membership_not_owner");
  const viewer = buildCustomerWebsiteAccess(accessFixture({ membership_role: "viewer" }));
  assert.equal(viewer.editing.available, false); assert.equal(viewer.editing.reason, "membership_read_only");
  const ownerless = buildCustomerWebsiteAccess(accessFixture({ owner_id: null, owner_account_active: null }));
  assert.equal(ownerless.account.status, "owner_unavailable"); assert.equal(ownerless.website.status, "owner_unavailable");
  assert.equal(ownerless.editing.available, false); assert.equal(ownerless.publishing.available, false);
});

test("invited Owner dashboard accepts the unpaid draft plan and immediately returns the Owner membership", async () => {
  const fake = fakePool((sql) => {
    if (sql.startsWith("SELECT acquisition_type")) return [{ acquisition_type:"self_service",subscription_state:"awaiting_payment",subscription_started_at:null,subscription_expires_at:null,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:false,subscription_grace_ended:false,account_active:true,editing_access_enabled:false }];
    if (sql.includes("FROM public.users AS customer")) return [{ display_name: "Luna Owner", email: "owner@example.test", onboarding_status: "pending", owner_website_count: 1 }];
    if (sql.includes("customer_plan_assignments")) return [{ plan_key: "legacy_free", display_name: "Unpaid draft" }];
    if (sql.includes("customer_plan_entitlements")) return PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? 1 : valueType === "boolean" ? false : null }));
    if (sql.includes("customer_plan_entitlement_overrides")) return [];
    if (sql.includes("FROM public.website_memberships AS membership")) return [{
      id: websiteId, slug: "luna-cafe", membership_role: "owner", business_name: "Luna Cafe", status: "active", lifecycle_state: "active",
      expires_at: null, created_at: time, updated_at: time, revision: 1, published: false, published_at: null,
      ...accessFixture({ published: false }),
    }];
    return [];
  });
  const result = await getCustomerDashboard(customerId, fake.getPool);
  assert.equal(result.plan.key, "legacy_free");
  assert.equal(result.plan.name, "Unpaid draft");
  assert.deepEqual(result.websiteUsage, { used: 1, limit: 1, canCreate: false });
  assert.equal(result.websites[0]?.membershipRole, "owner");
  assert.equal(result.websites[0]?.published, false);
});

test("onboarding completion is written transactionally and fails if a pending account was not updated", async () => {
  const pending = fakePool((sql) => sql.startsWith("UPDATE public.users") ? [{ id: customerId }] : []);
  const pendingClient = await pending.getPool().connect();
  await markCustomerOnboardingComplete(pendingClient, customerId, websiteId, { businessName: "Luna Cafe" });
  assert.match(pending.calls[0]!.sql, /onboarding_status = 'complete'/u);
  assert.deepEqual(pending.calls[0]!.values, [customerId, websiteId, JSON.stringify({ businessName: "Luna Cafe" })]);

  const complete = fakePool((sql) => sql.startsWith("SELECT onboarding_status") ? [{ onboarding_status: "complete" }] : []);
  const completeClient = await complete.getPool().connect();
  await markCustomerOnboardingComplete(completeClient, customerId, websiteId);

  const inconsistent = fakePool((sql) => sql.startsWith("SELECT onboarding_status") ? [{ onboarding_status: "pending" }] : []);
  const inconsistentClient = await inconsistent.getPool().connect();
  await assert.rejects(markCustomerOnboardingComplete(inconsistentClient, customerId, websiteId), { code: "ONBOARDING_COMPLETION_FAILED" });
});

test("onboarding state says whether the customer registered themselves, so only they get the focused first-website setup", async () => {
  const row = { onboarding_step: 1, onboarding_data: {}, onboarding_status: "pending", has_website: false };
  for (const [acquisition, expected] of [["self_service", true], ["admin_created", false], [null, true]] as const) {
    const fake = fakePool((sql) => sql.includes("FROM public.users AS customer") ? [{ ...row, acquisition_type: acquisition }] : []);
    const state = await getCustomerOnboarding(customerId, fake.getPool);
    assert.equal(state.selfService, expected, String(acquisition));
    assert.match(fake.calls[0]!.sql, /FROM public\.customer_lifecycles AS lifecycle WHERE lifecycle\.customer_id = customer\.id/u);
  }
});
