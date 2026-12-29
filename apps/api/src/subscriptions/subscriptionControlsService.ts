import { randomUUID } from "node:crypto";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { formatCustomerUtcDate } from "../customers/notificationContent.js";
import { createCustomerNotificationOnce } from "../customers/createCustomerNotification.js";
import { enforceCustomerLifecycle } from "../customers/customerLifecycleService.js";
import { hasPendingScheduledDowngrade } from "./subscriptionControlState.js";
import { getAdminBusinessPlusGrantStatus } from "./adminBusinessPlusGrant.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
export type ControlActor = { customerId: string; adminId?: never } | { customerId?: never; adminId: string };
const planRank: Record<string, number> = { legacy_free: -1, test_plan: -1, free: 0, basic: 1, premium: 2 };

async function lockCanonicalSubscription(tx: DatabaseQueryExecutor, customerId: string) {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT subscription.customer_id,subscription.plan_key,subscription.status,subscription.current_period_id,
       subscription.cancel_at_period_end,subscription.cancellation_requested_at,
       subscription.scheduled_downgrade_plan_key,subscription.scheduled_downgrade_effective_at,
       subscription.scheduled_downgrade_applied_at,subscription.renewal_billing_period,
       lifecycle.subscription_state AS lifecycle_state,
       current_period.id AS period_id,current_period.plan_key AS period_plan_key,
       current_period.billing_period AS current_billing_period,current_period.ends_at AS period_ends_at,
       lifecycle.subscription_started_at,lifecycle.subscription_expires_at
     FROM public.customer_lifecycles lifecycle
     JOIN public.customer_subscriptions subscription ON subscription.customer_id=lifecycle.customer_id AND subscription.website_id IS NULL
     LEFT JOIN public.customer_subscription_periods current_period
       ON current_period.id=subscription.current_period_id AND current_period.subscription_id=subscription.id
     WHERE subscription.customer_id=$1 FOR UPDATE OF lifecycle,subscription`, [customerId]);
  const row = result.rows[0];
  if (!row) throw new ApiError(404, "CUSTOMER_SUBSCRIPTION_NOT_FOUND", "The customer subscription could not be loaded.");
  if (row.plan_key === "test_plan") throw new ApiError(409, "TEST_PLAN_CONTROLS_UNAVAILABLE", "Test Plan is a one-time ten-minute access grant and has no renewal controls.");
  return row;
}

async function addControlEvent(tx: DatabaseQueryExecutor, input: {
  customerId: string; planKey: string; eventType: string; actor: ControlActor; startedAt?: unknown;
  expiresAt?: unknown; reason: string;
}) {
  const id=randomUUID();
  await tx.query(
    `INSERT INTO public.customer_subscription_events
       (customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,actor_customer_user_id,reason,id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [input.customerId,input.planKey,input.eventType,input.startedAt ?? null,input.expiresAt ?? null,input.actor.adminId ?? null,input.actor.customerId ?? null,input.reason.trim().slice(0,500),id]);
  return id;
}

export async function cancelCustomerSubscription(customerId: string, getPool: GetPool, actor: ControlActor = { customerId }) {
  return withTransaction(async tx => {
    const row = await lockCanonicalSubscription(tx, customerId);
    const expiry = row.subscription_expires_at as Date | string | null;
    if (row.status !== "active" || expiry === null) throw new ApiError(409, "SUBSCRIPTION_CANCELLATION_UNAVAILABLE", "Only an active subscription with a finite paid period can schedule cancellation.");
    if (row.cancel_at_period_end === true) return { cancellationRequestedAt: new Date(row.cancellation_requested_at as Date | string).toISOString(), expiresAt: new Date(expiry).toISOString(), updated: false };
    const active = await tx.query<{ active: boolean }>("SELECT $1::timestamptz>transaction_timestamp() AS active", [expiry]);
    if (!active.rows[0]?.active) throw new ApiError(409, "SUBSCRIPTION_CANCELLATION_UNAVAILABLE", "The paid subscription period has already ended.");
    const saved = await tx.query<{ requested_at: Date | string }>(
      `UPDATE public.customer_subscriptions SET cancel_at_period_end=true,cancellation_requested_at=clock_timestamp(),updated_at=clock_timestamp()
       WHERE customer_id=$1 AND website_id IS NULL RETURNING cancellation_requested_at AS requested_at`, [customerId]);
    const eventId=await addControlEvent(tx, { customerId, planKey: String(row.plan_key), eventType: "cancellation_scheduled", actor,
      startedAt: row.subscription_started_at, expiresAt: expiry, reason: `${actor.adminId ? "Administrator" : "Customer"} scheduled cancellation at the current paid period end.` });
    await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_cancellation_scheduled",title:"Subscription cancellation scheduled",message:`Your subscription is set to end on ${formatCustomerUtcDate(expiry)}. You can reactivate renewal before then.`,targetPath:"/customer/subscription",sourceEventType:"subscription.cancellation_scheduled",sourceEventId:eventId});
    return { cancellationRequestedAt: new Date(saved.rows[0]!.requested_at).toISOString(), expiresAt: new Date(expiry).toISOString(), updated: true };
  }, getPool);
}

export async function reactivateCustomerSubscription(customerId: string, getPool: GetPool, actor: ControlActor = { customerId }) {
  return withTransaction(async tx => {
    const row = await lockCanonicalSubscription(tx, customerId);
    const expiry = row.subscription_expires_at as Date | string | null;
    if (row.cancel_at_period_end !== true) return { reactivated: false, expiresAt: expiry === null ? null : new Date(expiry).toISOString() };
    if (expiry === null) throw new ApiError(409, "SUBSCRIPTION_REACTIVATION_UNAVAILABLE", "The subscription has no finite paid period to reactivate.");
    const active = await tx.query<{ active: boolean }>("SELECT $1::timestamptz>transaction_timestamp() AS active", [expiry]);
    if (!active.rows[0]?.active || row.status !== "active") throw new ApiError(409, "SUBSCRIPTION_REACTIVATION_UNAVAILABLE", "Cancellation can only be reactivated before the paid period ends.");
    await tx.query("UPDATE public.customer_subscriptions SET cancel_at_period_end=false,cancellation_requested_at=NULL,updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL", [customerId]);
    const eventId=await addControlEvent(tx, { customerId, planKey: String(row.plan_key), eventType: "cancellation_reactivated", actor,
      startedAt: row.subscription_started_at, expiresAt: expiry, reason: `${actor.adminId ? "Administrator" : "Customer"} reactivated future renewal eligibility.` });
    await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_reactivated",title:"Subscription reactivated",message:"Renewal eligibility has been restored for your subscription.",targetPath:"/customer/subscription",sourceEventType:"subscription.cancellation_reactivated",sourceEventId:eventId});
    return { reactivated: true, expiresAt: new Date(expiry).toISOString() };
  }, getPool);
}

export async function scheduleCustomerDowngrade(customerId: string, targetPlanKey: string, getPool: GetPool, actor: ControlActor = { customerId }) {
  return withTransaction(async tx => {
    const row = await lockCanonicalSubscription(tx, customerId);
    if((await getAdminBusinessPlusGrantStatus(tx,customerId))?.currentPeriodIsAdminGrant)throw new ApiError(409,"ADMIN_BUSINESS_PLUS_GRANT_DOWNGRADE_UNAVAILABLE","A scheduled downgrade cannot be applied to an administrator-granted Business Plus period.");
    const expiry = row.subscription_expires_at as Date | string | null;
    if (row.status !== "active" || expiry === null) throw new ApiError(409, "DOWNGRADE_SCHEDULING_UNAVAILABLE", "A downgrade can only be scheduled during a finite active subscription period.");
    const pendingDowngrade = hasPendingScheduledDowngrade(
      row.scheduled_downgrade_plan_key as string | null,
      row.scheduled_downgrade_applied_at as Date | string | null,
    );
    if (pendingDowngrade) {
      if (row.scheduled_downgrade_plan_key === targetPlanKey) return { targetPlanKey, effectiveAt: new Date(row.scheduled_downgrade_effective_at as Date | string).toISOString(), updated: false };
      throw new ApiError(409, "DOWNGRADE_ALREADY_SCHEDULED", "Cancel the existing scheduled downgrade before choosing another plan.");
    }
    if ((planRank[targetPlanKey] ?? -1) < 0 || (planRank[targetPlanKey] ?? -1) >= (planRank[String(row.plan_key)] ?? -1)) throw new ApiError(422, "DOWNGRADE_TARGET_INVALID", "Choose a lower public plan than the current subscription.");
    const target = await tx.query<{ configuration_version_id: string | null; price_version_id: string | null; billing_period: string | null }>(
      `SELECT plan.current_configuration_version_id AS configuration_version_id,
         version.id AS price_version_id,CASE WHEN version.id IS NOT NULL THEN price.billing_period END AS billing_period
       FROM public.customer_plans plan
       LEFT JOIN public.customer_plan_prices price ON price.plan_key=plan.plan_key AND price.currency='ETB'
         AND price.is_active AND price.billing_period<>'configure_period' AND price.current_price_version_id IS NOT NULL
       LEFT JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id
         AND version.plan_key=price.plan_key AND (plan.plan_key='free' OR version.purchasable)
       WHERE plan.plan_key=$1 AND plan.is_active AND plan.is_public
       ORDER BY price.updated_at DESC LIMIT 1 FOR SHARE OF plan`, [targetPlanKey]);
    const selected = target.rows[0];
    if (!selected?.configuration_version_id
      || (targetPlanKey !== "free" && (!selected.price_version_id || !selected.billing_period))
      || (selected.price_version_id !== null && !selected.billing_period)) {
      throw new ApiError(409, "DOWNGRADE_TARGET_UNAVAILABLE", "The target plan has no active configuration and required price snapshot.");
    }
    const update = await tx.query(
      `UPDATE public.customer_subscriptions SET scheduled_downgrade_plan_key=$2,
         scheduled_downgrade_configuration_version_id=$3,scheduled_downgrade_price_version_id=$4,
         scheduled_downgrade_billing_period=$5,scheduled_downgrade_effective_at=$6,scheduled_downgrade_applied_at=NULL,
         updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL`,
      [customerId,targetPlanKey,selected.configuration_version_id,selected.price_version_id,selected.billing_period,expiry]);
    if (!update.rowCount) throw new ApiError(404, "CUSTOMER_SUBSCRIPTION_NOT_FOUND", "The customer subscription could not be updated.");
    const eventId=await addControlEvent(tx, { customerId, planKey: String(row.plan_key), eventType: "downgrade_scheduled", actor,
      startedAt: row.subscription_started_at, expiresAt: expiry, reason: `${actor.adminId ? "Administrator" : "Customer"} scheduled a downgrade to ${targetPlanKey} at paid period end.` });
    await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_downgrade_scheduled",title:"Plan downgrade scheduled",message:`Your plan downgrade is scheduled to take effect on ${formatCustomerUtcDate(expiry)}.`,targetPath:"/customer/subscription",sourceEventType:"subscription.downgrade_scheduled",sourceEventId:eventId});
    return { targetPlanKey, effectiveAt: new Date(expiry).toISOString(), updated: true };
  }, getPool);
}

export async function cancelCustomerScheduledDowngrade(customerId: string, getPool: GetPool, actor: ControlActor = { customerId }) {
  return withTransaction(async tx => {
    const row = await lockCanonicalSubscription(tx, customerId);
    const targetPlanKey = row.scheduled_downgrade_plan_key as string | null;
    if (!hasPendingScheduledDowngrade(targetPlanKey, row.scheduled_downgrade_applied_at as Date | string | null)) return { cancelled: false };
    const expiry = row.scheduled_downgrade_effective_at as Date | string;
    const future = await tx.query<{ future: boolean }>("SELECT $1::timestamptz>transaction_timestamp() AS future", [expiry]);
    if (!future.rows[0]?.future) throw new ApiError(409, "DOWNGRADE_ALREADY_EFFECTIVE", "An effective downgrade cannot be cancelled.");
    await tx.query(`UPDATE public.customer_subscriptions SET scheduled_downgrade_plan_key=NULL,
      scheduled_downgrade_configuration_version_id=NULL,scheduled_downgrade_price_version_id=NULL,
      scheduled_downgrade_billing_period=NULL,scheduled_downgrade_effective_at=NULL,updated_at=clock_timestamp()
      WHERE customer_id=$1 AND website_id IS NULL`, [customerId]);
    const eventId=await addControlEvent(tx, { customerId, planKey: String(row.plan_key), eventType: "downgrade_cancelled", actor,
      startedAt: row.subscription_started_at, expiresAt: expiry, reason: `${actor.adminId ? "Administrator" : "Customer"} cancelled the scheduled downgrade to ${targetPlanKey}.` });
    await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_downgrade_cancelled",title:"Scheduled downgrade cancelled",message:"Your scheduled plan downgrade has been cancelled.",targetPath:"/customer/subscription",sourceEventType:"subscription.downgrade_cancelled",sourceEventId:eventId});
    return { cancelled: true };
  }, getPool);
}

export async function changeCustomerBillingPeriod(customerId: string, billingPeriod: string, getPool: GetPool, actor: ControlActor = { customerId }) {
  return withTransaction(async tx => {
    const row = await lockCanonicalSubscription(tx, customerId);
    const expiry = row.subscription_expires_at as Date | string | null;
    if (row.status !== "active" || expiry === null) throw new ApiError(409, "BILLING_SWITCH_UNAVAILABLE", "Billing period can only be changed for a finite active subscription.");
    if (!(new Set(["monthly","annual","yearly"])).has(billingPeriod)) throw new ApiError(422, "BILLING_PERIOD_UNSUPPORTED", "Choose a billing period supported by this plan.");
    const selectedPeriod = billingPeriod === "yearly" ? "annual" : billingPeriod;
    const price = await tx.query<{ id: string }>(
      `SELECT version.id FROM public.customer_plan_prices price
       JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id
         AND version.plan_key=price.plan_key AND version.purchasable
       WHERE price.plan_key=$1 AND price.currency='ETB' AND price.billing_period=$2 AND price.is_active
      LIMIT 1 FOR SHARE OF price,version`, [row.plan_key,selectedPeriod]);
    if (!price.rows[0]) throw new ApiError(409, "BILLING_PERIOD_UNAVAILABLE", "That billing period is not present as a purchasable price in the current catalog.");
    const currentPreference = (row.renewal_billing_period as string | null) ?? (row.current_billing_period as string | null);
    const responsePeriod = selectedPeriod === "annual" ? "yearly" : selectedPeriod;
    if ((currentPreference === "yearly" ? "annual" : currentPreference) === selectedPeriod) return { billingPeriod: responsePeriod, expiresAt: new Date(expiry).toISOString(), updated: false };
    await tx.query(`UPDATE public.customer_subscriptions SET renewal_billing_period=$2,updated_at=clock_timestamp()
      WHERE customer_id=$1 AND website_id IS NULL`, [customerId,selectedPeriod]);
    const eventId=await addControlEvent(tx, { customerId, planKey: String(row.plan_key), eventType: "billing_period_switched", actor,
      startedAt: row.subscription_started_at, expiresAt: expiry, reason: `${actor.adminId ? "Administrator" : "Customer"} changed the billing period to ${selectedPeriod} for the next renewal; the current period is unchanged.` });
    await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_billing_period_changed",title:"Next renewal billing period changed",message:`Your next renewal will use ${responsePeriod} billing. Your current paid period ends on ${formatCustomerUtcDate(expiry)}.`,targetPath:"/customer/subscription",sourceEventType:"subscription.billing_period_changed",sourceEventId:eventId});
    return { billingPeriod: responsePeriod, expiresAt: new Date(expiry).toISOString(), updated: true };
  }, getPool);
}

/**
 * Records an administrator boundary correction for the current paid monthly/yearly
 * period. Period rows are immutable; the adjustment ledger and lifecycle expiry
 * carry the effective boundary used by entitlement checks.
 */
export async function setCustomerSubscriptionExpiry(
  customerId: string,
  expiresAtInput: string,
  reason: string,
  getPool: GetPool,
  actor: Extract<ControlActor, { adminId: string }>,
) {
  const note = reason.trim();
  const expiresAt = new Date(expiresAtInput);
  if (!note) throw new ApiError(422, "SUBSCRIPTION_EXPIRY_REASON_REQUIRED", "A reason is required for an expiry adjustment.");
  if (!Number.isFinite(expiresAt.getTime())) throw new ApiError(422, "SUBSCRIPTION_EXPIRY_INVALID", "Choose a valid subscription expiry date and time.");

  return withTransaction(async tx => {
    const row = await lockCanonicalSubscription(tx, customerId);
    if (row.status !== "active" || row.lifecycle_state !== "active") {
      throw new ApiError(409, "SUBSCRIPTION_EXPIRY_ADJUSTMENT_UNAVAILABLE", "Expiry can only be adjusted while a paid subscription is active.");
    }
    if (!row.period_id || row.period_plan_key !== row.plan_key
      || !["monthly", "annual"].includes(String(row.current_billing_period))
      || !["free", "basic", "premium"].includes(String(row.plan_key))) {
      throw new ApiError(409, "SUBSCRIPTION_EXPIRY_ADJUSTMENT_UNAVAILABLE", "Expiry adjustment is available only for an active paid monthly or yearly subscription.");
    }
    if (hasPendingScheduledDowngrade(
      row.scheduled_downgrade_plan_key as string | null,
      row.scheduled_downgrade_applied_at as Date | string | null,
    )) {
      throw new ApiError(409, "SUBSCRIPTION_EXPIRY_ADJUSTMENT_UNAVAILABLE", "Cancel the pending scheduled downgrade before changing the subscription expiry.");
    }
    const startedAt = row.subscription_started_at as Date | string | null;
    const previousExpiry = row.subscription_expires_at as Date | string | null;
    if (!startedAt || !previousExpiry || expiresAt.getTime() <= new Date(startedAt).getTime()) {
      throw new ApiError(422, "SUBSCRIPTION_EXPIRY_INVALID", "The expiry must be after the current subscription period start.");
    }

    const updated = await tx.query(
      `UPDATE public.customer_lifecycles SET subscription_expires_at=$2,updated_at=clock_timestamp()
       WHERE customer_id=$1 AND subscription_state='active' RETURNING customer_id`,
      [customerId, expiresAt]);
    if (!updated.rowCount) throw new ApiError(409, "SUBSCRIPTION_EXPIRY_ADJUSTMENT_UNAVAILABLE", "The subscription is no longer active.");

    await tx.query(
      `INSERT INTO public.customer_subscription_period_adjustments
         (period_id,adjustment_type,actor_user_id,reason,details)
       VALUES($1,'boundary_correction',$2,$3,$4::jsonb)`,
      [row.period_id, actor.adminId, note.slice(0, 1000), JSON.stringify({
        source: "admin_expiry_control",
        previous_effective_ends_at: new Date(previousExpiry).toISOString(),
        effective_ends_at: expiresAt.toISOString(),
      })]);

    const lifecycle = await enforceCustomerLifecycle(customerId, tx);
    return {
      expiresAt: expiresAt.toISOString(),
      status: lifecycle.subscriptionState,
      updated: true,
    };
  }, getPool);
}

export async function prepareCustomerSubscriptionChange(customerId: string, getPool: GetPool) {
  return withTransaction(async tx => {
    await lockCanonicalSubscription(tx, customerId);
    return enforceCustomerLifecycle(customerId, tx);
  }, getPool);
}
