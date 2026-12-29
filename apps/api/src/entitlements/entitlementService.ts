import { randomUUID } from "node:crypto";
import {
  PLAN_ENTITLEMENT_FEATURES,
  PlanEntitlementFeatureKeySchema,
  isRegisteredEntitlementValue,
  type EntitlementAuditEvent,
  type CustomerEntitlementAuditEvent,
  type CustomerEntitlementOverride,
  type EntitlementOverride,
  type PlanEntitlementFeatureKey,
  type PlanEntitlementValue,
  type PlanKey,
} from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type Executor = DatabaseQueryExecutor;

function unavailable(message = "Plan entitlements are unavailable. Contact support."): ApiError {
  return new ApiError(503, "ENTITLEMENT_UNAVAILABLE", message);
}

function parseFeatureValue(featureKey: string, value: unknown): PlanEntitlementValue {
  if (!isRegisteredEntitlementValue(featureKey, value)) throw unavailable(`The configured entitlement '${featureKey}' is missing or invalid.`);
  return value;
}

export interface ResolvedEntitlements {
  planKey: PlanKey;
  planName: string;
  features: Array<{ key: PlanEntitlementFeatureKey; value: PlanEntitlementValue; source: "plan" | "override" | "customer_override"; operational: boolean }>;
  resolvedAt: string;
}

export async function resolveCustomerEntitlements(customerId: string, executor: Executor): Promise<ResolvedEntitlements> {
  const assignment = await executor.query<{ plan_key: PlanKey; display_name: string; unpaid_display_name?: string }>(
    `SELECT plan.plan_key, plan.display_name, unpaid_plan.display_name AS unpaid_display_name
     FROM public.customer_plan_assignments AS assignment
     JOIN public.users AS customer ON customer.id = assignment.user_id AND customer.platform_role = 'client' AND customer.is_active = true
     JOIN public.customer_plans AS plan ON plan.plan_key = assignment.plan_key
     LEFT JOIN public.customer_plans AS unpaid_plan ON unpaid_plan.plan_key = 'legacy_free'
     WHERE assignment.user_id = $1`, [customerId]);
  const assignedPlan = assignment.rows[0];
  if (!assignedPlan) throw unavailable("The customer's active plan assignment could not be loaded.");

  // The executor may be a checked-out transaction client. PostgreSQL clients
  // cannot execute two statements concurrently, so keep these reads ordered.
  const canonical = await executor.query<{ status?: string; plan_key?: PlanKey; period_ends_at:Date|string|null; benefit_snapshot: unknown; plan_display_name: string | null; test_plan_expired:boolean }>(
    `SELECT subscription.status,subscription.plan_key,period.ends_at AS period_ends_at,
         (subscription.plan_key='test_plan' AND (subscription.status<>'active' OR period.ends_at IS NULL OR period.ends_at<=transaction_timestamp())) AS test_plan_expired,
         CASE WHEN subscription.status IN ('active','grace') AND subscription.status='grace' AND subscription.scheduled_downgrade_applied_at IS NOT NULL
           THEN scheduled.feature_snapshot ELSE period.benefit_snapshot END AS benefit_snapshot,
         CASE WHEN subscription.status IN ('active','grace') AND subscription.status='grace' AND subscription.scheduled_downgrade_applied_at IS NOT NULL
           THEN scheduled.display_name ELSE period.plan_display_name END AS plan_display_name
     FROM public.customer_subscriptions subscription
     LEFT JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
     LEFT JOIN public.customer_plan_configuration_versions scheduled
       ON scheduled.id=subscription.scheduled_downgrade_configuration_version_id
     WHERE subscription.customer_id=$1`, [customerId]);
  const canonicalRow = canonical.rows[0];
  const manuallyDeactivated = canonicalRow?.status === "manually_deactivated";
  const testPlanExpired = Boolean(canonicalRow?.test_plan_expired);
  const snapshot = manuallyDeactivated || testPlanExpired || !["active","grace"].includes(canonicalRow?.status ?? "") ? null : canonicalRow?.benefit_snapshot;
  const hasSnapshot = snapshot !== null && typeof snapshot === "object" && !Array.isArray(snapshot);
  const trial = hasSnapshot ? undefined : (await executor.query<{plan_key:PlanKey;display_name:string;feature_snapshot:unknown}>(
    `SELECT lifecycle.trial_plan_key AS plan_key,config.display_name,config.feature_snapshot
     FROM public.customer_lifecycles lifecycle
     JOIN public.customer_plan_configuration_versions config
       ON config.id=lifecycle.trial_configuration_version_id AND config.plan_key=lifecycle.trial_plan_key
     WHERE lifecycle.customer_id=$1 AND lifecycle.trial_state='active'
       AND lifecycle.trial_expires_at>transaction_timestamp()`,[customerId])).rows[0];
  const entitlementPlanKey = testPlanExpired ? "legacy_free" : hasSnapshot ? assignedPlan.plan_key : trial?.plan_key ?? (manuallyDeactivated ? "legacy_free" : assignedPlan.plan_key);
  const entitlementSnapshot = hasSnapshot ? snapshot : trial?.feature_snapshot;
  const overridePlanKey = entitlementPlanKey === "test_plan" ? "premium" : entitlementPlanKey;
  const hasTrialSnapshot = entitlementSnapshot !== null && typeof entitlementSnapshot === "object" && !Array.isArray(entitlementSnapshot);
  const configuredRows = hasTrialSnapshot
    ? Object.entries(entitlementSnapshot as Record<string, unknown>).map(([feature_key,value]) => ({feature_key,value}))
    : (await executor.query<{ feature_key: string; value: unknown }>(
      "SELECT feature_key, value FROM public.customer_plan_entitlements WHERE plan_key = $1 ORDER BY feature_key", [entitlementPlanKey])).rows;
  const overrideRows = await executor.query<{ feature_key: string; value: unknown; customer_user_id: string | null }>(
    `SELECT DISTINCT ON (feature_key, (customer_user_id IS NOT NULL)) feature_key, value, customer_user_id
     FROM public.customer_plan_entitlement_overrides
     WHERE ((customer_user_id IS NULL AND plan_key = $1) OR customer_user_id = $2)
       AND cancelled_at IS NULL AND starts_at <= transaction_timestamp() AND expires_at > transaction_timestamp()
       ORDER BY feature_key, (customer_user_id IS NOT NULL), starts_at DESC, created_at DESC, id DESC`, [overridePlanKey, customerId]);
  const configured = new Map<string, unknown>();
  for (const row of configuredRows) {
    if (!PlanEntitlementFeatureKeySchema.safeParse(row.feature_key).success || configured.has(row.feature_key)) throw unavailable();
    configured.set(row.feature_key, row.value);
  }
  const planOverrides = new Map<string, unknown>();
  const customerOverrides = new Map<string, unknown>();
  for (const row of overrideRows.rows) {
    const target = row.customer_user_id == null ? planOverrides : customerOverrides;
    if (!PlanEntitlementFeatureKeySchema.safeParse(row.feature_key).success || target.has(row.feature_key)) throw unavailable();
    target.set(row.feature_key, row.value);
  }

  const features = PLAN_ENTITLEMENT_FEATURES.map((definition) => {
    if (!configured.has(definition.key)) throw unavailable(`The '${definition.key}' entitlement has not been configured for ${trial?.display_name ?? assignedPlan.display_name}.`);
    const hasCustomerOverride = customerOverrides.has(definition.key);
    const hasPlanOverride = planOverrides.has(definition.key);
    const value = parseFeatureValue(definition.key, hasCustomerOverride ? customerOverrides.get(definition.key) : hasPlanOverride ? planOverrides.get(definition.key) : configured.get(definition.key));
    return { key: definition.key, value, source: hasCustomerOverride ? "customer_override" as const : hasPlanOverride ? "override" as const : "plan" as const, operational: definition.operational };
  });
  return { planKey: entitlementPlanKey, planName: hasSnapshot ? canonicalRow!.plan_display_name ?? assignedPlan.display_name : trial?.display_name ?? (manuallyDeactivated || testPlanExpired ? assignedPlan.unpaid_display_name ?? "Unpaid draft" : assignedPlan.display_name), features, resolvedAt: new Date().toISOString() };
}

/** Resolve a plan for one owned website. New websites start on Free; only a
 * website owned at the legacy billing cutover can use the old account period. */
export async function resolveWebsiteEntitlements(customerId:string,websiteId:string,executor:Executor):Promise<ResolvedEntitlements>{
  const row=(await executor.query<{plan_key:PlanKey;display_name:string;feature_snapshot:unknown;website_created_at:Date|string;customer_id:string}>(`SELECT chosen.plan_key,chosen.display_name,chosen.feature_snapshot,website.created_at AS website_created_at,website_owner.owner_id AS customer_id FROM public.websites website
    JOIN LATERAL (SELECT member.user_id AS owner_id FROM public.website_memberships member WHERE member.website_id=website.id AND member.role='owner' LIMIT 1) website_owner ON true
    LEFT JOIN LATERAL (SELECT subscription.plan_key,period.plan_display_name AS display_name,period.benefit_snapshot,period.ends_at,subscription.status,false AS legacy FROM public.customer_subscriptions subscription JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id AND period.subscription_id=subscription.id WHERE subscription.website_id=website.id AND subscription.customer_id=website_owner.owner_id AND subscription.status IN ('active','grace') AND (period.ends_at IS NULL OR period.ends_at>transaction_timestamp())
        UNION ALL SELECT subscription.plan_key,period.plan_display_name,period.benefit_snapshot,COALESCE(lifecycle.subscription_expires_at,period.ends_at),subscription.status,true FROM public.customer_legacy_subscription_websites covered JOIN public.customer_subscriptions subscription ON subscription.id=covered.subscription_id AND subscription.customer_id=covered.customer_id JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id AND period.subscription_id=subscription.id LEFT JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=subscription.customer_id WHERE covered.website_id=website.id AND subscription.customer_id=website_owner.owner_id AND subscription.status IN ('active','grace') AND (COALESCE(lifecycle.subscription_expires_at,period.ends_at) IS NULL OR COALESCE(lifecycle.subscription_expires_at,period.ends_at)>transaction_timestamp())
      ORDER BY legacy LIMIT 1) paid ON true
    JOIN public.customer_plans fallback ON fallback.plan_key=CASE WHEN paid.plan_key IS NULL THEN 'free' ELSE paid.plan_key END
    LEFT JOIN public.customer_plan_configuration_versions fallback_config ON fallback_config.id=fallback.current_configuration_version_id
    CROSS JOIN LATERAL (SELECT COALESCE(paid.plan_key,fallback.plan_key) AS plan_key,COALESCE(paid.display_name,fallback_config.display_name,fallback.display_name) AS display_name,COALESCE(paid.benefit_snapshot,fallback_config.feature_snapshot) AS feature_snapshot) chosen
    WHERE website.id=$1 AND website_owner.owner_id=$2`,[websiteId,customerId])).rows[0];
  if(!row)throw new ApiError(404,"WEBSITE_NOT_FOUND","The website was not found.");
  let snapshot=row.feature_snapshot;let displayName=row.display_name;
  if(snapshot===null||typeof snapshot!=="object"||Array.isArray(snapshot)){const config=await executor.query<{display_name:string;feature_snapshot:unknown}>(`SELECT version.display_name,version.feature_snapshot FROM public.customer_plans plan JOIN public.customer_plan_configuration_versions version ON version.id=plan.current_configuration_version_id WHERE plan.plan_key=$1`,[row.plan_key]);snapshot=config.rows[0]?.feature_snapshot;displayName=config.rows[0]?.display_name??displayName;}
  let configuredRows:Array<{feature_key:string;value:unknown}>;if(snapshot&&typeof snapshot==="object"&&!Array.isArray(snapshot))configuredRows=Object.entries(snapshot as Record<string,unknown>).map(([feature_key,value])=>({feature_key,value}));else configuredRows=(await executor.query<{feature_key:string;value:unknown}>("SELECT feature_key,value FROM public.customer_plan_entitlements WHERE plan_key=$1 ORDER BY feature_key",[row.plan_key])).rows;
  const overrides=await executor.query<{feature_key:string;value:unknown;customer_user_id:string|null}>(`SELECT DISTINCT ON(feature_key,(customer_user_id IS NOT NULL)) feature_key,value,customer_user_id FROM public.customer_plan_entitlement_overrides WHERE ((customer_user_id IS NULL AND plan_key=$1) OR customer_user_id=$2) AND cancelled_at IS NULL AND starts_at<=transaction_timestamp() AND expires_at>transaction_timestamp() ORDER BY feature_key,(customer_user_id IS NOT NULL),starts_at DESC,created_at DESC,id DESC`,[row.plan_key,row.customer_id]);
  const configured=new Map(configuredRows.map((item)=>[item.feature_key,item.value]));const planOverrides=new Map<string,unknown>(),customerOverrides=new Map<string,unknown>();for(const item of overrides.rows)(item.customer_user_id===null?planOverrides:customerOverrides).set(item.feature_key,item.value);
  const features=PLAN_ENTITLEMENT_FEATURES.map(definition=>{if(!configured.has(definition.key))throw unavailable(`The '${definition.key}' entitlement has not been configured for ${displayName}.`);const own=customerOverrides.has(definition.key),shared=planOverrides.has(definition.key);return{key:definition.key,value:parseFeatureValue(definition.key,own?customerOverrides.get(definition.key):shared?planOverrides.get(definition.key):configured.get(definition.key)),source:own?"customer_override" as const:shared?"override" as const:"plan" as const,operational:definition.operational};});
  return{planKey:row.plan_key,planName:displayName,features,resolvedAt:new Date().toISOString()};
}

export async function getWebsiteSubscriptionAccess(customerId:string,websiteId:string,executor:Executor){
  const result=await executor.query<{status:string;ends_at:Date|string|null;in_period:boolean}>(`SELECT subscription.status,period.ends_at,(period.ends_at IS NULL OR period.ends_at>transaction_timestamp()) AS in_period FROM public.customer_subscriptions subscription
    LEFT JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id AND period.subscription_id=subscription.id
    WHERE subscription.customer_id=$1 AND subscription.website_id=$2`,[customerId,websiteId]);const row=result.rows[0];return{status:row?.status??null,active:row?.status==='active'&&row.in_period===true,grace:row?.status==='grace'&&row.in_period===true,expiresAt:row?.ends_at==null?null:new Date(row.ends_at).toISOString()};
}

export async function getCustomerEntitlements(customerId: string, getPool: GetPool): Promise<ResolvedEntitlements> {
  const client = await getPool().connect();
  try { return await resolveCustomerEntitlements(customerId, client); }
  finally { client.release(); }
}

export async function getWebsiteEditorAccess(
  websiteId: string,
  userId: string,
  platformRole: "admin" | "client",
  getPool: GetPool,
) {
  if (platformRole === "admin") return { role: "admin" as const, entitlements: null };
  const client = await getPool().connect();
  try {
    const access = await client.query<{ role: "owner" | "editor" | "viewer"; owner_id: string | null }>(
      `SELECT member.role, owner.user_id AS owner_id
       FROM public.website_memberships AS member
       LEFT JOIN public.website_memberships AS owner
         ON owner.website_id = member.website_id AND owner.role = 'owner'
       WHERE member.website_id = $1 AND member.user_id = $2`, [websiteId, userId]);
    const row = access.rows[0];
    if (!row) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    if (!row.owner_id) throw unavailable("The website owner's plan assignment could not be loaded.");
    const entitlements = await resolveWebsiteEntitlements(row.owner_id, websiteId, client);
    return { role: row.role, entitlements };
  } finally { client.release(); }
}

export function featureValue(entitlements: ResolvedEntitlements, featureKey: PlanEntitlementFeatureKey): PlanEntitlementValue {
  const feature = entitlements.features.find((entry) => entry.key === featureKey);
  if (!feature) throw unavailable(`The '${featureKey}' entitlement could not be resolved.`);
  return feature.value;
}

export async function requireEnabledFeature(executor: Executor, customerId: string, featureKey: PlanEntitlementFeatureKey, websiteId?:string): Promise<void> {
  const entitlements = websiteId?await resolveWebsiteEntitlements(customerId,websiteId,executor):await resolveCustomerEntitlements(customerId, executor);
  if (featureValue(entitlements, featureKey) !== true) {
    throw new ApiError(403, "PLAN_FEATURE_DISABLED", `The ${featureKey.replaceAll("_", " ")} feature is not available on the assigned plan.`, { cause: undefined });
  }
}

export async function enforceAdditionalLimit(
  executor: Executor,
  customerId: string,
  featureKey: Extract<PlanEntitlementFeatureKey, "website_limit" | "menu_item_limit" | "menu_category_limit" | "gallery_image_limit" | "team_member_limit">,
  currentCount: number,
  proposedCount: number,
  websiteId?:string,
): Promise<void> {
  if (proposedCount <= currentCount) return;
  const entitlements = websiteId?await resolveWebsiteEntitlements(customerId,websiteId,executor):await resolveCustomerEntitlements(customerId, executor);
  const limit = featureValue(entitlements, featureKey);
  if (typeof limit === "number" && proposedCount > limit) {
    const code = featureKey === "website_limit" ? "WEBSITE_LIMIT_REACHED" : "PLAN_LIMIT_REACHED";
    throw new ApiError(403, code, `This change exceeds the current ${featureKey.replaceAll("_", " ")} limit.`, { cause: undefined });
  }
}

function entitlementEvent(row: Record<string, unknown>): EntitlementAuditEvent {
  return {
    id: String(row.id), actorUserId: row.actor_user_id === null ? null : String(row.actor_user_id), action: row.action_type as EntitlementAuditEvent["action"],
    ...(row.actor_name !== undefined ? { actorName: row.actor_name === null ? null : String(row.actor_name) } : {}),
    ...(row.actor_email !== undefined ? { actorEmail: row.actor_email === null ? null : String(row.actor_email) } : {}),
    planKey: row.plan_key as PlanKey, featureKey: PlanEntitlementFeatureKeySchema.parse(row.feature_key),
    overrideId: row.override_id === null ? null : String(row.override_id),
    previousValue: row.previous_value === null ? null : row.previous_value as PlanEntitlementValue,
    nextValue: row.next_value === null ? null : row.next_value as PlanEntitlementValue,
    metadata: (row.metadata ?? {}) as Record<string, unknown>, occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
  };
}

function customerEntitlementEvent(row: Record<string, unknown>): CustomerEntitlementAuditEvent {
  return {
    id: String(row.id), actorUserId: row.actor_user_id === null ? null : String(row.actor_user_id), action: row.action_type as CustomerEntitlementAuditEvent["action"],
    ...(row.actor_name !== undefined ? { actorName: row.actor_name === null ? null : String(row.actor_name) } : {}),
    ...(row.actor_email !== undefined ? { actorEmail: row.actor_email === null ? null : String(row.actor_email) } : {}),
    customerUserId: String(row.customer_user_id), featureKey: PlanEntitlementFeatureKeySchema.parse(row.feature_key),
    overrideId: row.override_id === null ? null : String(row.override_id),
    previousValue: row.previous_value === null ? null : row.previous_value as PlanEntitlementValue,
    nextValue: row.next_value === null ? null : row.next_value as PlanEntitlementValue,
    metadata: (row.metadata ?? {}) as Record<string, unknown>, occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
  };
}

function requireOverrideReason(reason: string | null | undefined): string {
  const normalized = reason?.trim();
  if (!normalized) throw new ApiError(400, "ENTITLEMENT_OVERRIDE_REASON_REQUIRED", "Provide a reason for this override change.");
  if (normalized.length > 500) throw new ApiError(400, "ENTITLEMENT_OVERRIDE_REASON_INVALID", "Override reasons cannot exceed 500 characters.");
  return normalized;
}

async function insertAudit(tx: Executor, actorUserId: string, action: string, planKey: PlanKey | null, customerUserId: string | null, featureKey: PlanEntitlementFeatureKey, overrideId: string | null, previousValue: PlanEntitlementValue | null, nextValue: PlanEntitlementValue | null, metadata: Record<string, unknown> = {}) {
  await tx.query(
    `INSERT INTO public.customer_plan_entitlement_audit_events
       (id, actor_user_id, action_type, plan_key, customer_user_id, feature_key, override_id, previous_value, next_value, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb)`,
    [randomUUID(), actorUserId, action, planKey, customerUserId, featureKey, overrideId,
      previousValue === null ? null : JSON.stringify(previousValue), nextValue === null ? null : JSON.stringify(nextValue), JSON.stringify(metadata)]);
}

function customerEntitlementOverride(row: Record<string, unknown>): CustomerEntitlementOverride {
  const key = String(row.feature_key);
  return {
    id: String(row.id), customerUserId: String(row.customer_user_id), featureKey: PlanEntitlementFeatureKeySchema.parse(key),
    value: parseFeatureValue(key, row.value), startsAt: new Date(row.starts_at as Date | string).toISOString(), expiresAt: new Date(row.expires_at as Date | string).toISOString(),
    createdByUserId: String(row.created_by_user_id), createdAt: new Date(row.created_at as Date | string).toISOString(),
    ...(row.created_by_name !== undefined ? { createdByName: row.created_by_name === null ? null : String(row.created_by_name) } : {}),
    ...(row.created_by_email !== undefined ? { createdByEmail: row.created_by_email === null ? null : String(row.created_by_email) } : {}),
    ...(row.customer_display_name !== undefined ? { customerDisplayName: row.customer_display_name === null ? null : String(row.customer_display_name) } : {}),
    ...(row.customer_email !== undefined ? { customerEmail: row.customer_email === null ? null : String(row.customer_email) } : {}),
    updatedByUserId: row.updated_by_user_id === null ? null : String(row.updated_by_user_id),
    ...(row.updated_by_name !== undefined ? { updatedByName: row.updated_by_name === null ? null : String(row.updated_by_name) } : {}),
    ...(row.updated_by_email !== undefined ? { updatedByEmail: row.updated_by_email === null ? null : String(row.updated_by_email) } : {}),
    updatedAt: new Date(row.updated_at as Date | string).toISOString(), reason: row.reason === null ? null : String(row.reason),
    cancelledAt: row.cancelled_at === null ? null : new Date(row.cancelled_at as Date | string).toISOString(),
    cancelledByUserId: row.cancelled_by_user_id === null ? null : String(row.cancelled_by_user_id),
    cancellationReason: row.cancellation_reason === null ? null : String(row.cancellation_reason), status: row.status as CustomerEntitlementOverride["status"],
  };
}

async function publishConfigurationVersion(tx: Executor, planKey: PlanKey) {
  const plan = await tx.query<{display_name:string;website_limit:number|null}>("SELECT display_name,website_limit FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE",[planKey]);
  const features = await tx.query<{feature_key:string;value:unknown}>("SELECT feature_key,value FROM public.customer_plan_entitlements WHERE plan_key=$1 ORDER BY feature_key",[planKey]);
  const next = await tx.query<{version_number:number}>("SELECT coalesce(max(version_number),0)+1 AS version_number FROM public.customer_plan_configuration_versions WHERE plan_key=$1",[planKey]);
  const inserted = await tx.query<{id:string}>(
    `INSERT INTO public.customer_plan_configuration_versions(plan_key,version_number,display_name,website_limit,feature_snapshot,provenance)
     VALUES($1,$2,$3,$4,$5::jsonb,'admin_update') RETURNING id`,
    [planKey,next.rows[0]!.version_number,plan.rows[0]!.display_name,plan.rows[0]!.website_limit,JSON.stringify(Object.fromEntries(features.rows.map(row=>[row.feature_key,row.value])))],
  );
  await tx.query("UPDATE public.customer_plans SET current_configuration_version_id=$2 WHERE plan_key=$1",[planKey,inserted.rows[0]!.id]);
}

export async function listConfiguredPlans(getPool: GetPool, publicOnly = false) {
  const client = await getPool().connect();
  try {
    const [plans, entitlements] = await Promise.all([
      client.query<{ plan_key: PlanKey; display_name: string; is_active: boolean }>(`SELECT plan_key, display_name, is_active FROM public.customer_plans ${publicOnly ? "WHERE is_public=true AND is_active=true AND plan_key NOT IN ('legacy_free','test_plan')" : "WHERE plan_key NOT IN ('legacy_free','test_plan')"} ORDER BY CASE plan_key WHEN 'free' THEN 1 WHEN 'basic' THEN 2 ELSE 3 END`),
      client.query<{ plan_key: PlanKey; feature_key: string; value: unknown }>("SELECT plan_key, feature_key, value FROM public.customer_plan_entitlements ORDER BY plan_key, feature_key"),
    ]);
    const result = plans.rows.map((plan) => ({
      planKey: plan.plan_key, displayName: plan.display_name, isActive: plan.is_active,
      features: entitlements.rows.filter((entry) => entry.plan_key === plan.plan_key).map((entry) => ({ key: PlanEntitlementFeatureKeySchema.parse(entry.feature_key), value: parseFeatureValue(entry.feature_key, entry.value) })),
    }));
    return result;
  } finally { client.release(); }
}

export async function updatePlanEntitlement(planKey: PlanKey, featureKey: PlanEntitlementFeatureKey, value: PlanEntitlementValue, actorUserId: string, reason: string | undefined, getPool: GetPool) {
  if (planKey === "test_plan") throw new ApiError(422, "TEST_PLAN_CONFIGURATION_LOCKED", "Test Plan features are snapshotted from Business Plus at grant time.");
  parseFeatureValue(featureKey, value);
  return withTransaction(async (tx) => {
    const current = await tx.query<{ value: unknown }>(
      "SELECT value FROM public.customer_plan_entitlements WHERE plan_key = $1 AND feature_key = $2 FOR UPDATE", [planKey, featureKey]);
    if (!current.rows[0]) throw unavailable(`The '${featureKey}' entitlement is missing for ${planKey}.`);
    const previous = parseFeatureValue(featureKey, current.rows[0].value);
    if (JSON.stringify(previous) === JSON.stringify(value)) return { planKey, featureKey, value: previous, updated: false };
    await tx.query(
      `UPDATE public.customer_plan_entitlements SET value = $3::jsonb, updated_by_user_id = $4, updated_at = clock_timestamp()
       WHERE plan_key = $1 AND feature_key = $2`, [planKey, featureKey, JSON.stringify(value), actorUserId]);
    if (featureKey === "website_limit") await tx.query(
      "UPDATE public.customer_plans SET website_limit = $2 WHERE plan_key = $1", [planKey, value]);
    await insertAudit(tx, actorUserId, "plan_entitlement.updated", planKey, null, featureKey, null, previous, value, reason ? { reason } : {});
    await publishConfigurationVersion(tx,planKey);
    return { planKey, featureKey, value, updated: true };
  }, getPool);
}

export async function updatePlanEntitlements(planKey: PlanKey, changes: Array<{ featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue }>, actorUserId: string, reason: string | undefined, getPool: GetPool) {
  if (planKey === "test_plan") throw new ApiError(422, "TEST_PLAN_CONFIGURATION_LOCKED", "Test Plan features are snapshotted from Business Plus at grant time.");
  if (changes.length === 0 || new Set(changes.map(({ featureKey }) => featureKey)).size !== changes.length) throw new ApiError(400, "INVALID_ENTITLEMENT_CHANGES", "Each plan feature can only be changed once per save.");
  for (const { featureKey, value } of changes) parseFeatureValue(featureKey, value);
  return withTransaction(async (tx) => {
    const currentRows = await tx.query<{ feature_key: string; value: unknown }>(
      "SELECT feature_key, value FROM public.customer_plan_entitlements WHERE plan_key = $1 AND feature_key = ANY($2::text[]) ORDER BY feature_key FOR UPDATE",
      [planKey, changes.map(({ featureKey }) => featureKey)],
    );
    const current = new Map(currentRows.rows.map((row) => [row.feature_key, parseFeatureValue(row.feature_key, row.value)]));
    if (current.size !== changes.length) throw unavailable(`One or more registered entitlements are missing for ${planKey}.`);
    const updated: Array<{ planKey: PlanKey; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; updated: boolean }> = [];
    for (const { featureKey, value } of changes) {
      const previous = current.get(featureKey);
      if (previous === undefined) throw unavailable(`The '${featureKey}' entitlement is missing for ${planKey}.`);
      const didUpdate = JSON.stringify(previous) !== JSON.stringify(value);
      if (didUpdate) {
        await tx.query("UPDATE public.customer_plan_entitlements SET value=$3::jsonb, updated_by_user_id=$4, updated_at=clock_timestamp() WHERE plan_key=$1 AND feature_key=$2", [planKey, featureKey, JSON.stringify(value), actorUserId]);
        if (featureKey === "website_limit") await tx.query("UPDATE public.customer_plans SET website_limit=$2 WHERE plan_key=$1", [planKey, value]);
        await insertAudit(tx, actorUserId, "plan_entitlement.updated", planKey, null, featureKey, null, previous, value, reason ? { reason } : {});
      }
      updated.push({ planKey, featureKey, value: didUpdate ? value : previous, updated: didUpdate });
    }
    if (updated.some(entry=>entry.updated)) await publishConfigurationVersion(tx,planKey);
    return { planKey, updates: updated };
  }, getPool);
}

const overrideColumns = `id, plan_key, customer_user_id, feature_key, value, starts_at, expires_at, created_by_user_id, created_at,
  updated_by_user_id, updated_at, reason, cancelled_at, cancelled_by_user_id, cancellation_reason,
  CASE WHEN cancelled_at IS NOT NULL THEN 'cancelled'
       WHEN starts_at > transaction_timestamp() THEN 'scheduled'
       WHEN expires_at <= transaction_timestamp() THEN 'expired'
       ELSE 'active' END AS status`;

function entitlementOverride(row: Record<string, unknown>): EntitlementOverride {
  const key = String(row.feature_key);
  return {
    id: String(row.id), planKey: row.plan_key as PlanKey, featureKey: PlanEntitlementFeatureKeySchema.parse(key),
    value: parseFeatureValue(key, row.value), startsAt: new Date(row.starts_at as Date | string).toISOString(), expiresAt: new Date(row.expires_at as Date | string).toISOString(),
    createdByUserId: String(row.created_by_user_id), createdAt: new Date(row.created_at as Date | string).toISOString(),
    ...(row.created_by_name !== undefined ? { createdByName: row.created_by_name === null ? null : String(row.created_by_name) } : {}),
    ...(row.created_by_email !== undefined ? { createdByEmail: row.created_by_email === null ? null : String(row.created_by_email) } : {}),
    ...(row.updated_by_name !== undefined ? { updatedByName: row.updated_by_name === null ? null : String(row.updated_by_name) } : {}),
    ...(row.updated_by_email !== undefined ? { updatedByEmail: row.updated_by_email === null ? null : String(row.updated_by_email) } : {}),
    updatedByUserId: row.updated_by_user_id === null ? null : String(row.updated_by_user_id), updatedAt: new Date(row.updated_at as Date | string).toISOString(),
    reason: row.reason === null ? null : String(row.reason), cancelledAt: row.cancelled_at === null ? null : new Date(row.cancelled_at as Date | string).toISOString(),
    cancelledByUserId: row.cancelled_by_user_id === null ? null : String(row.cancelled_by_user_id), cancellationReason: row.cancellation_reason === null ? null : String(row.cancellation_reason),
    status: row.status as EntitlementOverride["status"],
  };
}

export async function listEntitlementOverrides(filters: { status?: string; planKey?: PlanKey; limit: number; offset: number }, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(
      `SELECT override.id, override.plan_key, override.feature_key, override.value, override.starts_at, override.expires_at,
         override.created_by_user_id, override.created_at, creator.display_name AS created_by_name, creator.email AS created_by_email,
         override.updated_by_user_id, override.updated_at, updater.display_name AS updated_by_name, updater.email AS updated_by_email,
         override.reason, override.cancelled_at, override.cancelled_by_user_id, override.cancellation_reason,
         CASE WHEN override.cancelled_at IS NOT NULL THEN 'cancelled'
              WHEN override.starts_at > transaction_timestamp() THEN 'scheduled'
              WHEN override.expires_at <= transaction_timestamp() THEN 'expired'
              ELSE 'active' END AS status
       FROM public.customer_plan_entitlement_overrides AS override
       JOIN public.users AS creator ON creator.id = override.created_by_user_id
       LEFT JOIN public.users AS updater ON updater.id = override.updated_by_user_id
       WHERE override.customer_user_id IS NULL AND ($1::text IS NULL OR override.plan_key = $1)
         AND ($2::text IS NULL OR CASE WHEN override.cancelled_at IS NOT NULL THEN 'cancelled' WHEN override.starts_at > transaction_timestamp() THEN 'scheduled' WHEN override.expires_at <= transaction_timestamp() THEN 'expired' ELSE 'active' END = $2)
       ORDER BY override.created_at DESC, override.id DESC LIMIT $3 OFFSET $4`, [filters.planKey ?? null, filters.status ?? null, filters.limit, filters.offset]);
    return result.rows.map(entitlementOverride);
  } finally { client.release(); }
}

export async function listCustomerEntitlementOverrides(filters: { customerUserId?: string; status?: string; limit: number; offset: number }, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(
      `SELECT override.id, override.customer_user_id, override.plan_key, override.feature_key, override.value,
         override.starts_at, override.expires_at, override.created_by_user_id, override.created_at,
         creator.display_name AS created_by_name, creator.email AS created_by_email,
         customer.display_name AS customer_display_name, customer.email AS customer_email,
         override.updated_by_user_id, override.updated_at, updater.display_name AS updated_by_name, updater.email AS updated_by_email,
         override.reason, override.cancelled_at, override.cancelled_by_user_id, override.cancellation_reason,
         CASE WHEN override.cancelled_at IS NOT NULL THEN 'cancelled'
              WHEN override.starts_at > transaction_timestamp() THEN 'scheduled'
              WHEN override.expires_at <= transaction_timestamp() THEN 'expired'
              ELSE 'active' END AS status
       FROM public.customer_plan_entitlement_overrides AS override
       JOIN public.users AS creator ON creator.id=override.created_by_user_id
       JOIN public.users AS customer ON customer.id=override.customer_user_id
       LEFT JOIN public.users AS updater ON updater.id=override.updated_by_user_id
       WHERE override.customer_user_id IS NOT NULL
         AND ($1::uuid IS NULL OR override.customer_user_id=$1)
         AND ($2::text IS NULL OR CASE WHEN override.cancelled_at IS NOT NULL THEN 'cancelled' WHEN override.starts_at > transaction_timestamp() THEN 'scheduled' WHEN override.expires_at <= transaction_timestamp() THEN 'expired' ELSE 'active' END=$2)
       ORDER BY override.created_at DESC,override.id DESC LIMIT $3 OFFSET $4`,
      [filters.customerUserId ?? null, filters.status ?? null, filters.limit, filters.offset],
    );
    return result.rows.map(customerEntitlementOverride);
  } finally { client.release(); }
}

export async function createEntitlementOverride(input: { planKey: PlanKey; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }, actorUserId: string, getPool: GetPool) {
  if (input.planKey === "test_plan") throw new ApiError(422, "TEST_PLAN_OVERRIDE_UNSUPPORTED", "Apply Test Plan feature changes through the Business Plus plan configuration.");
  parseFeatureValue(input.featureKey, input.value);
  const reason = requireOverrideReason(input.reason);
  return withTransaction(async (tx) => {
    const id = randomUUID();
    const inserted = await tx.query<Record<string, unknown>>(
      `INSERT INTO public.customer_plan_entitlement_overrides
         (id, plan_key, feature_key, value, starts_at, expires_at, created_by_user_id, reason)
       VALUES ($1,$2,$3,$4::jsonb,$5::timestamptz,$6::timestamptz,$7,$8)
       RETURNING ${overrideColumns}`,
      [id, input.planKey, input.featureKey, JSON.stringify(input.value), input.startsAt, input.expiresAt, actorUserId, reason]);
    await insertAudit(tx, actorUserId, "override.created", input.planKey, null, input.featureKey, id, null, input.value, { startsAt: input.startsAt, expiresAt: input.expiresAt, reason });
    return entitlementOverride(inserted.rows[0]!);
  }, getPool);
}

export async function updateEntitlementOverride(id: string, input: { value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }, actorUserId: string, getPool: GetPool) {
  const reason = requireOverrideReason(input.reason);
  return withTransaction(async (tx) => {
    const locked = await tx.query<Record<string, unknown>>(`SELECT ${overrideColumns} FROM public.customer_plan_entitlement_overrides WHERE id = $1 AND customer_user_id IS NULL FOR UPDATE`, [id]);
    const existing = locked.rows[0];
    if (!existing) throw new ApiError(404, "ENTITLEMENT_OVERRIDE_NOT_FOUND", "The entitlement override was not found.");
    if (existing.status === "cancelled" || existing.status === "expired") throw new ApiError(409, "ENTITLEMENT_OVERRIDE_CLOSED", "Expired or cancelled overrides cannot be changed.");
    const featureKey = String(existing.feature_key) as PlanEntitlementFeatureKey;
    parseFeatureValue(featureKey, input.value);
    const previous = entitlementOverride(existing);
    const updated = await tx.query<Record<string, unknown>>(
      `UPDATE public.customer_plan_entitlement_overrides
       SET value=$2::jsonb, starts_at=$3::timestamptz, expires_at=$4::timestamptz, reason=$5,
           updated_by_user_id=$6, updated_at=clock_timestamp()
       WHERE id=$1 RETURNING ${overrideColumns}`,
      [id, JSON.stringify(input.value), input.startsAt, input.expiresAt, reason, actorUserId]);
    const result = entitlementOverride(updated.rows[0]!);
    await insertAudit(tx, actorUserId, "override.updated", result.planKey, null, result.featureKey, id, previous.value, result.value, {
      previousStartsAt: previous.startsAt, startsAt: result.startsAt, previousExpiresAt: previous.expiresAt, expiresAt: result.expiresAt,
      previousReason: previous.reason, reason,
    });
    return result;
  }, getPool);
}

export async function cancelEntitlementOverride(id: string, reason: string, actorUserId: string, getPool: GetPool) {
  const cancellationReason = requireOverrideReason(reason);
  return withTransaction(async (tx) => {
    const locked = await tx.query<Record<string, unknown>>(`SELECT ${overrideColumns} FROM public.customer_plan_entitlement_overrides WHERE id = $1 AND customer_user_id IS NULL FOR UPDATE`, [id]);
    const existing = locked.rows[0];
    if (!existing) throw new ApiError(404, "ENTITLEMENT_OVERRIDE_NOT_FOUND", "The entitlement override was not found.");
    const previous = entitlementOverride(existing);
    if (previous.status === "cancelled") return previous;
    if (previous.status === "expired") throw new ApiError(409, "ENTITLEMENT_OVERRIDE_CLOSED", "Expired overrides cannot be cancelled.");
    const updated = await tx.query<Record<string, unknown>>(
      `UPDATE public.customer_plan_entitlement_overrides
       SET cancelled_at=clock_timestamp(), cancelled_by_user_id=$2, cancellation_reason=$3,
           updated_by_user_id=$2, updated_at=clock_timestamp()
       WHERE id=$1 RETURNING ${overrideColumns}`, [id, actorUserId, cancellationReason]);
    const result = entitlementOverride(updated.rows[0]!);
    await insertAudit(tx, actorUserId, "override.cancelled", result.planKey, null, result.featureKey, id, previous.value, null, { reason: cancellationReason });
    return result;
  }, getPool);
}

export async function createCustomerEntitlementOverride(input: { customerUserId: string; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }, actorUserId: string, getPool: GetPool) {
  parseFeatureValue(input.featureKey, input.value);
  const reason = requireOverrideReason(input.reason);
  return withTransaction(async (tx) => {
    const customer = await tx.query<{ id: string }>("SELECT id FROM public.users WHERE id=$1 AND platform_role='client' FOR KEY SHARE", [input.customerUserId]);
    if (!customer.rows[0]) throw new ApiError(404, "ENTITLEMENT_CUSTOMER_NOT_FOUND", "The target customer was not found.");
    const id = randomUUID();
    const inserted = await tx.query<Record<string, unknown>>(
      `INSERT INTO public.customer_plan_entitlement_overrides
         (id,plan_key,customer_user_id,feature_key,value,starts_at,expires_at,created_by_user_id,reason)
       VALUES($1,NULL,$2,$3,$4::jsonb,$5::timestamptz,$6::timestamptz,$7,$8)
       RETURNING ${overrideColumns}`,
      [id,input.customerUserId,input.featureKey,JSON.stringify(input.value),input.startsAt,input.expiresAt,actorUserId,reason]);
    await insertAudit(tx,actorUserId,"override.created",null,input.customerUserId,input.featureKey,id,null,input.value,
      {startsAt:input.startsAt,expiresAt:input.expiresAt,reason});
    return customerEntitlementOverride(inserted.rows[0]!);
  },getPool);
}

export async function updateCustomerEntitlementOverride(id: string, input: { value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }, actorUserId: string, getPool: GetPool) {
  const reason = requireOverrideReason(input.reason);
  return withTransaction(async (tx) => {
    const locked = await tx.query<Record<string,unknown>>(`SELECT ${overrideColumns} FROM public.customer_plan_entitlement_overrides WHERE id=$1 AND customer_user_id IS NOT NULL FOR UPDATE`,[id]);
    const existing = locked.rows[0];
    if (!existing) throw new ApiError(404,"ENTITLEMENT_OVERRIDE_NOT_FOUND","The customer entitlement override was not found.");
    if (existing.status === "cancelled" || existing.status === "expired") throw new ApiError(409,"ENTITLEMENT_OVERRIDE_CLOSED","Expired or cancelled overrides cannot be changed.");
    const customerUserId=String(existing.customer_user_id), featureKey=String(existing.feature_key) as PlanEntitlementFeatureKey;
    parseFeatureValue(featureKey,input.value);
    const previous=customerEntitlementOverride(existing);
    const updated=await tx.query<Record<string,unknown>>(
      `UPDATE public.customer_plan_entitlement_overrides
       SET value=$2::jsonb,starts_at=$3::timestamptz,expires_at=$4::timestamptz,reason=$5,
           updated_by_user_id=$6,updated_at=clock_timestamp()
       WHERE id=$1 AND customer_user_id IS NOT NULL RETURNING ${overrideColumns}`,
      [id,JSON.stringify(input.value),input.startsAt,input.expiresAt,reason,actorUserId]);
    const result=customerEntitlementOverride(updated.rows[0]!);
    await insertAudit(tx,actorUserId,"override.updated",null,customerUserId,featureKey,id,previous.value,result.value,
      {previousStartsAt:previous.startsAt,startsAt:result.startsAt,previousExpiresAt:previous.expiresAt,expiresAt:result.expiresAt,previousReason:previous.reason,reason});
    return result;
  },getPool);
}

export async function cancelCustomerEntitlementOverride(id: string, reason: string, actorUserId: string, getPool: GetPool) {
  const cancellationReason=requireOverrideReason(reason);
  return withTransaction(async (tx) => {
    const locked=await tx.query<Record<string,unknown>>(`SELECT ${overrideColumns} FROM public.customer_plan_entitlement_overrides WHERE id=$1 AND customer_user_id IS NOT NULL FOR UPDATE`,[id]);
    const existing=locked.rows[0];
    if(!existing)throw new ApiError(404,"ENTITLEMENT_OVERRIDE_NOT_FOUND","The customer entitlement override was not found.");
    const previous=customerEntitlementOverride(existing);
    if(previous.status==="cancelled")return previous;
    if(previous.status==="expired")throw new ApiError(409,"ENTITLEMENT_OVERRIDE_CLOSED","Expired overrides cannot be cancelled.");
    const updated=await tx.query<Record<string,unknown>>(
      `UPDATE public.customer_plan_entitlement_overrides
       SET cancelled_at=clock_timestamp(),cancelled_by_user_id=$2,cancellation_reason=$3,
           updated_by_user_id=$2,updated_at=clock_timestamp()
       WHERE id=$1 AND customer_user_id IS NOT NULL RETURNING ${overrideColumns}`,
      [id,actorUserId,cancellationReason]);
    const result=customerEntitlementOverride(updated.rows[0]!);
    await insertAudit(tx,actorUserId,"override.cancelled",null,result.customerUserId,result.featureKey,id,previous.value,null,{reason:cancellationReason});
    return result;
  },getPool);
}

/** Append expiry events atomically; the resolver remains independent of this processor. */
export async function processExpiredEntitlementOverrides(batchSize: number, getPool: GetPool): Promise<number> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
    throw new ApiError(500, "ENTITLEMENT_EXPIRY_BATCH_INVALID", "The entitlement expiry batch size is invalid.");
  }
  return withTransaction(async (tx) => {
    const result = await tx.query<{ processed: number }>(
      `WITH candidates AS MATERIALIZED (
         SELECT override.id, override.plan_key, override.customer_user_id, override.feature_key,
                override.value, override.starts_at, override.expires_at
         FROM public.customer_plan_entitlement_overrides AS override
         WHERE override.cancelled_at IS NULL
           AND override.starts_at <= transaction_timestamp()
           AND override.expires_at <= transaction_timestamp()
           AND NOT EXISTS (
             SELECT 1 FROM public.customer_plan_entitlement_audit_events AS event
             WHERE event.override_id = override.id AND event.action_type = 'override.expired'
           )
         ORDER BY override.expires_at, override.id
         LIMIT $1
         FOR UPDATE OF override SKIP LOCKED
       ), inserted AS (
         INSERT INTO public.customer_plan_entitlement_audit_events
           (id, actor_user_id, action_type, plan_key, customer_user_id, feature_key,
            override_id, previous_value, next_value, metadata)
         SELECT gen_random_uuid(), NULL, 'override.expired', candidate.plan_key,
                candidate.customer_user_id, candidate.feature_key, candidate.id,
                candidate.value, NULL,
                jsonb_build_object(
                  'scope', CASE WHEN candidate.customer_user_id IS NULL THEN 'plan' ELSE 'customer' END,
                  'startsAt', candidate.starts_at,
                  'expiresAt', candidate.expires_at,
                  'processedAt', clock_timestamp()
                )
         FROM candidates AS candidate
         ON CONFLICT (override_id) WHERE action_type = 'override.expired' DO NOTHING
         RETURNING id
       )
       SELECT count(*)::int AS processed FROM inserted`,
      [batchSize],
    );
    return Number(result.rows[0]?.processed ?? 0);
  }, getPool);
}

export async function listEntitlementAudit(filters: { planKey?: PlanKey; featureKey?: PlanEntitlementFeatureKey; limit: number; offset: number }, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(
      `SELECT event.id, event.actor_user_id, actor.display_name AS actor_name, actor.email AS actor_email,
         event.action_type, event.plan_key, event.feature_key, event.override_id, event.previous_value, event.next_value, event.metadata, event.occurred_at
       FROM public.customer_plan_entitlement_audit_events AS event
       LEFT JOIN public.users AS actor ON actor.id = event.actor_user_id
       WHERE event.customer_user_id IS NULL AND ($1::text IS NULL OR event.plan_key = $1) AND ($2::text IS NULL OR event.feature_key = $2)
       ORDER BY event.occurred_at DESC, event.id DESC LIMIT $3 OFFSET $4`, [filters.planKey ?? null, filters.featureKey ?? null, filters.limit, filters.offset]);
    return result.rows.map(entitlementEvent);
  } finally { client.release(); }
}

export async function listCustomerEntitlementAudit(filters: { customerUserId?: string; featureKey?: PlanEntitlementFeatureKey; limit: number; offset: number }, getPool: GetPool) {
  const client=await getPool().connect();
  try {
    const result=await client.query<Record<string,unknown>>(
      `SELECT event.id,event.actor_user_id,actor.display_name AS actor_name,actor.email AS actor_email,
         event.action_type,event.customer_user_id,event.feature_key,event.override_id,event.previous_value,
         event.next_value,event.metadata,event.occurred_at
       FROM public.customer_plan_entitlement_audit_events AS event
       LEFT JOIN public.users AS actor ON actor.id=event.actor_user_id
       WHERE event.customer_user_id IS NOT NULL
         AND ($1::uuid IS NULL OR event.customer_user_id=$1)
         AND ($2::text IS NULL OR event.feature_key=$2)
       ORDER BY event.occurred_at DESC,event.id DESC LIMIT $3 OFFSET $4`,
      [filters.customerUserId ?? null,filters.featureKey ?? null,filters.limit,filters.offset]);
    return result.rows.map(customerEntitlementEvent);
  } finally { client.release(); }
}
