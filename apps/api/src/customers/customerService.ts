import { ApiError } from "../errors/apiError.js";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import {
  CustomerDashboardSchema,
  CustomerAccountUpdateInputSchema,
  CustomerIdentitySchema,
  CustomerOnboardingDataSchema, CustomerOnboardingDraftDataSchema,
  CustomerOnboardingStateSchema,
  type CustomerOnboardingProgressInput,
  type PlanEntitlementFeatureKey,
} from "@habesha/contracts";
import { featureValue, resolveCustomerEntitlements } from "../entitlements/entitlementService.js";
import { canCustomerAccessWebsite } from "../auth/websiteAuthorization.js";
import { customerCanCreateWebsite, customerCanWriteWebsite } from "./customerAccessPolicy.js";
import { PUBLIC_ADMIN_TRIAL_ACCESS_SQL, PUBLIC_PAID_GRACE_ACCESS_SQL, PUBLIC_PAID_SUBSCRIPTION_ACCESS_SQL, PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL } from "../publicSites/publicWebsiteLifecycle.js";
import { withTransaction } from "../database/transaction.js";
import { enforceCustomerLifecycle } from "./customerLifecycleService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

export type DashboardWebsiteAccessRow = {
  owner_id: string | null; owner_account_active: boolean | null; owner_acquisition_type: string | null;
  owner_subscription_state: string | null; owner_subscription_expires_at: Date | string | null; owner_grace_ends_at: Date | string | null;
  owner_trial_state: string | null; owner_trial_expires_at: Date | string | null;
  owner_public_lifecycle_accessible: boolean; owner_paid_active: boolean; owner_paid_grace: boolean; owner_trial_active: boolean;
  owner_trial_expired: boolean; website_expired: boolean; website_lifecycle_suspended: boolean;
  status: "active" | "suspended"; expires_at: Date | string | null; published: boolean;
  membership_role: "owner" | "editor" | "viewer";
};

export function buildCustomerWebsiteAccess(site: DashboardWebsiteAccessRow) {
  if (!site.owner_id) return {
    account: { status: "owner_unavailable" as const, subscriptionExpiresAt: null, graceEndsAt: null, trialExpiresAt: null },
    website: { status: "owner_unavailable" as const, expiresAt: site.expires_at === null ? null : new Date(site.expires_at).toISOString() },
    editing: { available: false, reason: "owner_unavailable" as const },
    publishing: { available: false, reason: "owner_unavailable" as const },
  };

  const accountStatus = site.owner_account_active === false ? "account_suspended"
    : site.owner_paid_active ? "paid_active"
    : site.owner_paid_grace ? "paid_grace"
    : site.owner_subscription_state === "manually_deactivated" ? "manually_deactivated"
    : site.owner_trial_active ? "trial_active"
    : site.owner_trial_expired ? "trial_expired"
    : site.owner_subscription_state === "expired" || site.owner_subscription_state === "active" || site.owner_subscription_state === "grace" ? "paid_expired"
    : "no_active_coverage";
  const effectiveLifecycle = {
    accountActive: site.owner_account_active === true,
    acquisitionType: site.owner_acquisition_type,
    subscriptionState: accountStatus === "paid_active" ? "active" : accountStatus === "paid_grace" ? "grace" : accountStatus === "paid_expired" ? "expired" : site.owner_subscription_state ?? "",
    trialState: accountStatus === "trial_active" ? "active" : accountStatus === "trial_expired" ? "expired" : site.owner_trial_state ?? "",
  };
  const canEditRole = canCustomerAccessWebsite(site.membership_role, "PUT", "content");
  const canPublishRole = canCustomerAccessWebsite(site.membership_role, "POST", "publish");
  const canEdit = canEditRole && customerCanWriteWebsite(effectiveLifecycle, "content");
  const canPublish = canPublishRole && customerCanWriteWebsite(effectiveLifecycle, "publish");
  const reason = (allowed: boolean, roleAllowed: boolean, path: "content" | "publish") => {
    if (allowed) return "available" as const;
    if (!site.owner_account_active) return "account_suspended" as const;
    if (!roleAllowed) return path === "content" ? "membership_read_only" as const : "membership_not_owner" as const;
    if (accountStatus === "paid_grace") return "paid_grace" as const;
    if (accountStatus === "trial_expired") return "trial_expired" as const;
    return "subscription_inactive" as const;
  };
  const websiteStatus = site.status === "suspended"
    ? site.website_lifecycle_suspended ? "account_expiry_suspension" as const : "administrator_suspended" as const
    : site.website_expired ? "website_expired" as const
    : !site.published ? "unpublished" as const
    : !site.owner_public_lifecycle_accessible ? "account_restricted" as const
    : "publicly_accessible" as const;
  return {
    account: {
      status: accountStatus,
      subscriptionExpiresAt: site.owner_subscription_expires_at === null ? null : new Date(site.owner_subscription_expires_at).toISOString(),
      graceEndsAt: site.owner_paid_grace && site.owner_subscription_expires_at !== null
      ? new Date(site.owner_grace_ends_at!).toISOString()
        : null,
      trialExpiresAt: site.owner_trial_expires_at === null ? null : new Date(site.owner_trial_expires_at).toISOString(),
    },
    website: { status: websiteStatus, expiresAt: site.expires_at === null ? null : new Date(site.expires_at).toISOString() },
    editing: { available: canEdit, reason: reason(canEdit, canEditRole, "content") },
    publishing: { available: canPublish, reason: reason(canPublish, canPublishRole, "publish") },
  };
}

export async function updateCustomerAccount(customerId: string, input: unknown, getPool: GetPool) {
  const { displayName } = CustomerAccountUpdateInputSchema.parse(input);
  const client = await getPool().connect();
  try {
    const result = await client.query<{
      id: string; email: string; display_name: string; platform_role: string; created_at: Date | string;
    }>(
      `UPDATE public.users SET display_name = $2, updated_at = clock_timestamp()
       WHERE id = $1 AND platform_role = 'client' AND is_active = true
       RETURNING id, email, display_name, platform_role, created_at`, [customerId, displayName]);
    const row = result.rows[0];
    if (!row) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
    return CustomerIdentitySchema.parse({ id: row.id, email: row.email, displayName: row.display_name, platformRole: row.platform_role, createdAt: new Date(row.created_at).toISOString() });
  } finally { client.release(); }
}

export async function getCustomerOnboarding(customerId: string, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<{
      onboarding_step: number;
      onboarding_data: unknown;
      onboarding_status: "pending" | "complete";
      has_website: boolean;
      acquisition_type?: string | null;
    }>(
      `SELECT customer.onboarding_step, customer.onboarding_data, customer.onboarding_status,
         EXISTS (SELECT 1 FROM public.website_memberships AS membership WHERE membership.user_id = customer.id AND membership.role = 'owner') AS has_website,
         (SELECT lifecycle.acquisition_type FROM public.customer_lifecycles AS lifecycle WHERE lifecycle.customer_id = customer.id) AS acquisition_type
       FROM public.users AS customer
       WHERE customer.id = $1 AND customer.platform_role = 'client' AND customer.is_active = true`,
      [customerId],
    );
    const row = result.rows[0];
    if (!row) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
    return CustomerOnboardingStateSchema.parse({
      step: row.onboarding_step,
      data: CustomerOnboardingDraftDataSchema.parse(row.onboarding_data),
      complete: row.onboarding_status === "complete" || row.has_website,
      hasWebsite: row.has_website,
      // Accounts made by an administrator keep the ordinary portal; only self-registered ones get the focused setup.
      selfService: row.acquisition_type !== "admin_created",
    });
  } finally { client.release(); }
}

export async function saveCustomerOnboarding(customerId: string, input: CustomerOnboardingProgressInput, getPool: GetPool): Promise<void> {
  const client = await getPool().connect();
  try {
    const result = await client.query(
      `UPDATE public.users
       SET onboarding_step = $2,
           onboarding_data = onboarding_data || $3::jsonb,
           updated_at = clock_timestamp()
       WHERE id = $1 AND platform_role = 'client' AND is_active = true
         AND onboarding_status = 'pending' AND onboarding_website_id IS NULL
       RETURNING id`,
      [customerId, input.step, JSON.stringify(input.data)],
    );
    if (result.rowCount === 0) {
      const state = await client.query<{ has_website: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM public.website_memberships WHERE user_id = $1 AND role = 'owner') AS has_website
         FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true`, [customerId]);
      if (!state.rows[0]) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
      if (state.rows[0].has_website) throw new ApiError(409, "ONBOARDING_ALREADY_COMPLETE", "This account already has a website.");
      throw new ApiError(409, "ONBOARDING_ALREADY_COMPLETE", "Onboarding has already been completed.");
    }
  } finally { client.release(); }
}

export async function isCustomerSlugAvailable(slug: string, getPool: GetPool): Promise<boolean> {
  const client = await getPool().connect();
  try {
    const result = await client.query<{ available: boolean }>(
      "SELECT NOT EXISTS (SELECT 1 FROM public.websites WHERE slug = $1) AS available", [slug]);
    return result.rows[0]?.available === true;
  } finally { client.release(); }
}

export async function getCustomerDashboard(customerId: string, getPool: GetPool) {
  return withTransaction(async (client) => {
    const lifecycle = await enforceCustomerLifecycle(customerId, client);
    const customerResult = await client.query<{
      display_name: string;
      email: string;
      onboarding_status: "pending" | "complete";
      owner_website_count: number;
    }>(
      `SELECT customer.display_name, customer.email, customer.onboarding_status,
         (SELECT count(*)::int FROM public.website_memberships AS owned WHERE owned.user_id = customer.id AND owned.role = 'owner') AS owner_website_count
       FROM public.users AS customer
       WHERE customer.id = $1 AND customer.platform_role = 'client' AND customer.is_active = true`, [customerId]);
    const customer = customerResult.rows[0];
    if (!customer) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
    const entitlements = await resolveCustomerEntitlements(customerId, client);

    const websitesResult = await client.query<DashboardWebsiteAccessRow & {
      id: string; slug: string; business_name: string | null; catalog_template_id: string | null; has_orders: boolean; status: "active" | "suspended";
      membership_role: "owner" | "editor" | "viewer";
      lifecycle_state: "active" | "suspended" | "expired"; expires_at: Date | string | null;
      created_at: Date | string; updated_at: Date | string; revision: number | string | null;
      published: boolean; published_at: Date | string | null;
    }>(
      `SELECT site.id, site.slug, membership.role AS membership_role, COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') AS business_name, COALESCE(draft.catalog_template_id, version.catalog_template_id) AS catalog_template_id,
         EXISTS(SELECT 1 FROM public.website_orders order_row WHERE order_row.website_id=site.id) AS has_orders,
         site.status, CASE WHEN site.status = 'suspended' THEN 'suspended'
           WHEN site.expires_at IS NOT NULL AND site.expires_at <= transaction_timestamp() THEN 'expired'
           ELSE 'active' END AS lifecycle_state,
         site.expires_at, site.created_at, site.updated_at, draft.revision,
         (site.published_version_id IS NOT NULL) AS published, version.published_at, site.lifecycle_suspended AS website_lifecycle_suspended,
         owner.user_id AS owner_id, owner_account.is_active AS owner_account_active,
         lifecycle.acquisition_type AS owner_acquisition_type, lifecycle.subscription_state AS owner_subscription_state,
         lifecycle.subscription_expires_at AS owner_subscription_expires_at,
         CASE WHEN (${PUBLIC_PAID_GRACE_ACCESS_SQL}) THEN lifecycle.subscription_expires_at+interval '168 hours' ELSE NULL END AS owner_grace_ends_at,
         lifecycle.trial_state AS owner_trial_state, lifecycle.trial_expires_at AS owner_trial_expires_at,
         ${PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL} AS owner_public_lifecycle_accessible,
         COALESCE((${PUBLIC_PAID_SUBSCRIPTION_ACCESS_SQL}),false) AS owner_paid_active,
         COALESCE((${PUBLIC_PAID_GRACE_ACCESS_SQL}),false) AS owner_paid_grace,
         COALESCE((${PUBLIC_ADMIN_TRIAL_ACCESS_SQL}),false) AS owner_trial_active,
         COALESCE((lifecycle.trial_state='expired' OR (lifecycle.trial_state='active' AND lifecycle.trial_expires_at<=transaction_timestamp())),false) AS owner_trial_expired,
         COALESCE((site.expires_at IS NOT NULL AND site.expires_at<=transaction_timestamp()),false) AS website_expired
       FROM public.website_memberships AS membership
       JOIN public.websites AS site ON site.id = membership.website_id
       LEFT JOIN public.website_memberships AS owner ON owner.website_id=site.id AND owner.role='owner'
       LEFT JOIN public.customer_lifecycles AS lifecycle ON lifecycle.customer_id=owner.user_id\n       LEFT JOIN public.customer_subscriptions AS subscription ON subscription.customer_id=owner.user_id
       LEFT JOIN public.users AS owner_account ON owner_account.id=owner.user_id
       LEFT JOIN public.website_drafts AS draft ON draft.website_id = site.id
       LEFT JOIN public.website_versions AS version ON version.id = site.published_version_id AND version.website_id = site.id
       WHERE membership.user_id = $1 AND owner_account.is_active = true
       ORDER BY site.updated_at DESC, site.id`, [customerId]);

    const used = Number(customer.owner_website_count);
    const resolvedLimit = featureValue(entitlements, "website_limit");
    const limit = resolvedLimit === null ? null : Number(resolvedLimit);
    return CustomerDashboardSchema.parse({
      customer: { displayName: customer.display_name, email: customer.email, subscriptionState: lifecycle.subscriptionState },
      plan: { key: entitlements.planKey, name: entitlements.planName, websiteLimit: limit },
      websiteUsage: { used, limit, canCreate: limit === null || used < limit },
      onboardingComplete: customer.onboarding_status === "complete" || used > 0,
      websites: websitesResult.rows.map((site) => ({
        id: site.id,
        slug: site.slug,
        catalogTemplateId: site.catalog_template_id,
        hasOrders: site.has_orders,
        membershipRole: site.membership_role,
        businessName: site.business_name,
        status: site.status,
        lifecycleState: site.lifecycle_state,
        expiresAt: site.expires_at === null ? null : new Date(site.expires_at).toISOString(),
        createdAt: new Date(site.created_at).toISOString(),
        updatedAt: new Date(site.updated_at).toISOString(),
        revision: site.revision === null ? null : Number(site.revision),
        published: site.published,
        publishedAt: site.published_at === null ? null : new Date(site.published_at).toISOString(),
        access: buildCustomerWebsiteAccess(site),
      })),
    });
  }, getPool);
}

export async function assertCustomerWebsiteEntitlement(transaction: DatabaseQueryExecutor, customerId: string): Promise<void> {
  const entitlements = await resolveCustomerEntitlements(customerId, transaction);
  const limit = featureValue(entitlements, "website_limit");
  const owned = await transaction.query<{ owned_count: number | string }>(
    "SELECT count(*)::int AS owned_count FROM public.website_memberships WHERE user_id = $1 AND role = 'owner'", [customerId]);
  if (!owned.rows[0]) throw new ApiError(503, "ENTITLEMENT_UNAVAILABLE", "The customer's website usage could not be loaded.");
  if (limit !== null && Number(owned.rows[0].owned_count) >= Number(limit)) {
    throw new ApiError(403, "WEBSITE_LIMIT_REACHED", "This account has reached its current plan website limit.");
  }
}

export async function assertCustomerWebsiteCreationAllowed(transaction: DatabaseQueryExecutor, customerId: string): Promise<void> {
  const lifecycle = await enforceCustomerLifecycle(customerId, transaction);
  if (lifecycle.accountActive === false) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
  if (!customerCanCreateWebsite(lifecycle)) {
    throw new ApiError(403, "WEBSITE_CREATION_UNAVAILABLE", "New websites cannot be created during the paid subscription grace period.");
  }
}

export async function assertCustomerWebsiteContentEditingAllowed(transaction: DatabaseQueryExecutor, customerId: string): Promise<void> {
  const lifecycle = await enforceCustomerLifecycle(customerId, transaction);
  if (lifecycle.accountActive === false) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
  if (!customerCanWriteWebsite(lifecycle, "content")) {
    throw new ApiError(403, "CUSTOMER_EDITING_UNAVAILABLE", "Website content cannot be edited in the current account state.");
  }
}

export async function markCustomerOnboardingComplete(transaction: DatabaseQueryExecutor, customerId: string, websiteId: string, data?: unknown): Promise<void> {
  const updated = await transaction.query<{ id: string }>(
    `UPDATE public.users
     SET onboarding_status = 'complete', onboarding_completed_at = clock_timestamp(),
         onboarding_website_id = $2, onboarding_step = 4,
         onboarding_data = COALESCE($3::jsonb, onboarding_data), updated_at = clock_timestamp()
     WHERE id = $1 AND platform_role = 'client' AND is_active = true AND onboarding_status = 'pending'`,
    [customerId, websiteId, data === undefined ? null : JSON.stringify(data)]);
  if (updated.rowCount === 0) {
    const state = await transaction.query<{ onboarding_status: string }>(
      "SELECT onboarding_status FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true", [customerId]);
    if (state.rows[0]?.onboarding_status !== "complete") {
      throw new ApiError(409, "ONBOARDING_COMPLETION_FAILED", "Website onboarding could not be completed.");
    }
  }
}
