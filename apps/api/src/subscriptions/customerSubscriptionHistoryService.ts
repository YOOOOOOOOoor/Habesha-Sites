import { CustomerSubscriptionHistoryQuerySchema, CustomerSubscriptionHistoryResponseSchema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type HistoryRow = Record<string, unknown>;

function normalizeIsoTimestamp(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (!(value instanceof Date) && typeof value !== "string") return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

function normalizeSubscriptionPeriodDates(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const period = value as Record<string, unknown>;
  return {
    ...period,
    startedAt: normalizeIsoTimestamp(period.startedAt),
    endsAt: normalizeIsoTimestamp(period.endsAt),
    purchasedAt: normalizeIsoTimestamp(period.purchasedAt),
  };
}

function normalizeTrialDates(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const trial = value as Record<string, unknown>;
  return {
    ...trial,
    startedAt: normalizeIsoTimestamp(trial.startedAt),
    expiresAt: normalizeIsoTimestamp(trial.expiresAt),
    endedAt: normalizeIsoTimestamp(trial.endedAt),
  };
}

function eventDescription(eventType: string) {
  const descriptions: Record<string, string> = {
    activated: "Subscription activated", renewed: "Subscription renewed", upgraded: "Subscription upgraded",
    grace_started: "Paid subscription grace period started", expired: "Paid subscription expired",
    business_plus_activated: "Business Plus activated", business_plus_deactivated: "Business Plus deactivated",
    business_plus_reactivated: "Business Plus reactivated", cancellation_scheduled: "Subscription cancellation scheduled",
    cancellation_reactivated: "Subscription renewal reactivated", downgrade_scheduled: "Plan downgrade scheduled",
    downgrade_cancelled: "Scheduled downgrade cancelled", downgraded: "Scheduled plan downgrade completed",
    billing_period_switch_scheduled: "Billing-period change scheduled", billing_period_switched: "Next-renewal billing preference changed",
    test_plan_granted: "One-time Test Plan granted (10 minutes)",
    plan_changed: "Plan changed", period_recorded: "Subscription period recorded", trial_granted: "Trial granted",
    trial_regranted: "Trial regranted", trial_expired: "Trial expired", trial_converted: "Trial converted to paid subscription",
  };
  return descriptions[eventType] ?? eventType;
}

function eventStatus(eventType: string): "completed" | "scheduled" | "cancelled" {
  if (["cancellation_scheduled", "downgrade_scheduled", "billing_period_switch_scheduled"].includes(eventType)) return "scheduled";
  if (eventType === "downgrade_cancelled") return "cancelled";
  return "completed";
}

/** Customer history contains only immutable audit/period records. Payment events remain in payment history. */
export async function listCustomerSubscriptionHistory(customerId: string, queryInput: unknown, getPool: GetPool) {
  const query = CustomerSubscriptionHistoryQuerySchema.parse(queryInput);
  const client = await getPool().connect();
  try {
    const result = await client.query<HistoryRow>(`WITH timeline AS (
      SELECT event.id, 'subscription_event'::text AS source, event.event_type::text AS event_type,
        event.occurred_at,
        CASE WHEN event.event_type IN ('cancellation_scheduled','downgrade_scheduled','billing_period_switch_scheduled') THEN event.expires_at END AS effective_at,
        CASE WHEN event.actor_customer_user_id=event.customer_id THEN event.reason END AS detail,
        event.plan_key::text AS plan_key, period.plan_display_name AS plan_name,
        period.billing_period::text AS billing_period, assignment.previous_plan_key::text AS previous_plan_key,
        assignment.new_plan_key::text AS new_plan_key,
        CASE WHEN period.id IS NULL THEN NULL ELSE jsonb_build_object(
          'id',period.id,'planKey',period.plan_key,'planName',period.plan_display_name,'billingPeriod',period.billing_period,
          'startedAt',period.started_at,'endsAt',period.ends_at,'purchasedAt',period.purchased_at,'sourceKind',period.source_kind,
          'priceSnapshot',CASE WHEN price_version.id IS NULL THEN NULL ELSE jsonb_build_object(
            'amount',price_version.amount,'currency',btrim(price_version.currency),'billingPeriod',price_version.billing_period) END
        ) END AS subscription_period,
        NULL::jsonb AS trial
      FROM public.customer_subscription_events event
      LEFT JOIN public.customer_plan_assignment_events assignment ON assignment.request_id=event.plan_change_request_id
        AND assignment.customer_id=event.customer_id
      LEFT JOIN public.customer_subscription_event_period_links event_period_link ON event_period_link.event_id=event.id
        AND event_period_link.customer_id=event.customer_id AND event_period_link.plan_key=event.plan_key
      LEFT JOIN public.customer_subscription_periods period ON period.id=COALESCE(event_period_link.period_id,
        (SELECT source_period.id FROM public.customer_subscription_periods source_period WHERE source_period.source_event_id=event.id LIMIT 1))
      LEFT JOIN public.customer_plan_price_versions price_version ON price_version.id=period.price_version_id
        AND price_version.plan_key=period.plan_key
      WHERE event.customer_id=$1

      UNION ALL

      SELECT assignment.id, 'plan_assignment'::text, 'plan_changed'::text, assignment.occurred_at,
        NULL::timestamptz, NULL::text,
        assignment.new_plan_key::text, NULL::text, NULL::text, assignment.previous_plan_key::text,
        assignment.new_plan_key::text, NULL::jsonb, NULL::jsonb
      FROM public.customer_plan_assignment_events assignment
      WHERE assignment.customer_id=$1 AND NOT EXISTS (
        SELECT 1 FROM public.customer_subscription_events event
        WHERE event.customer_id=assignment.customer_id
          AND (event.plan_change_request_id=assignment.request_id OR event.id=assignment.subscription_event_id)
      )

      UNION ALL

      SELECT period.id, 'subscription_period'::text, 'period_recorded'::text, period.started_at,
        NULL::timestamptz, NULL::text,
        period.plan_key::text, period.plan_display_name, period.billing_period::text, NULL::text, NULL::text,
        jsonb_build_object('id',period.id,'planKey',period.plan_key,'planName',period.plan_display_name,
          'billingPeriod',period.billing_period,'startedAt',period.started_at,'endsAt',period.ends_at,
          'purchasedAt',period.purchased_at,'sourceKind',period.source_kind,
          'priceSnapshot',CASE WHEN price_version.id IS NULL THEN NULL ELSE jsonb_build_object(
            'amount',price_version.amount,'currency',btrim(price_version.currency),'billingPeriod',price_version.billing_period) END),
        NULL::jsonb
      FROM public.customer_subscription_periods period
      LEFT JOIN public.customer_plan_price_versions price_version ON price_version.id=period.price_version_id
        AND price_version.plan_key=period.plan_key
      WHERE period.customer_id=$1 AND period.source_event_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.customer_subscription_event_period_links event_period_link WHERE event_period_link.period_id=period.id
      )

      UNION ALL

      SELECT trial.id, 'trial_audit'::text,
        CASE trial.action WHEN 'granted' THEN 'trial_granted' WHEN 'regranted' THEN 'trial_regranted'
          WHEN 'expired' THEN 'trial_expired' ELSE 'trial_converted' END,
        trial.occurred_at, NULL::timestamptz, NULL::text, trial.trial_plan_key::text, configuration.display_name, NULL::text, NULL::text, NULL::text,
        NULL::jsonb, jsonb_build_object('action',trial.action,'startedAt',trial.trial_started_at,
          'expiresAt',trial.trial_expires_at,'endedAt',trial.trial_ended_at,
          'durationSeconds',trial.trial_duration_seconds,'planKey',trial.trial_plan_key,
          'planName',configuration.display_name,'configurationVersionId',trial.trial_configuration_version_id)
      FROM public.customer_trial_audit_events trial
      LEFT JOIN public.customer_plan_configuration_versions configuration ON configuration.id=trial.trial_configuration_version_id
        AND configuration.plan_key=trial.trial_plan_key
      WHERE trial.customer_id=$1
    )
    SELECT id,source,event_type,occurred_at,effective_at,detail,plan_key,plan_name,billing_period,previous_plan_key,new_plan_key,
      subscription_period,trial
    FROM timeline
    ORDER BY occurred_at DESC,id DESC,source ASC
    LIMIT $2 OFFSET $3`, [customerId, query.limit + 1, query.offset]);
    const hasNext = result.rows.length > query.limit;
    const events = result.rows.slice(0, query.limit).map((row) => {
      const eventType = String(row.event_type);
      return {
        id: String(row.id), source: String(row.source), eventType,
        status: eventStatus(eventType), occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
        effectiveAt: row.effective_at == null ? null : new Date(row.effective_at as Date | string).toISOString(),
        description: eventDescription(eventType), detail: row.detail == null ? null : String(row.detail),
        planKey: row.plan_key === null ? null : String(row.plan_key),
        planName: row.plan_name === null ? null : String(row.plan_name),
        billingPeriod: row.billing_period === null ? null : String(row.billing_period),
        previousPlanKey: row.previous_plan_key === null ? null : String(row.previous_plan_key),
        newPlanKey: row.new_plan_key === null ? null : String(row.new_plan_key),
        subscriptionPeriod: normalizeSubscriptionPeriodDates(row.subscription_period ?? null),
        trial: normalizeTrialDates(row.trial ?? null),
      };
    });
    return CustomerSubscriptionHistoryResponseSchema.parse({ events, hasNext, limit: query.limit, offset: query.offset });
  } finally { client.release(); }
}
