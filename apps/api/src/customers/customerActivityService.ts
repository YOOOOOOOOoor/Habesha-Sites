import { AdminCustomerActivityQuerySchema, AdminCustomerActivityResponseSchema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

const customerActivitySql = `WITH raw_activity AS (
  SELECT ev.id::text event_id,'activity'::text source,ev.action_type::text event_type,ev.occurred_at,
    replace(ev.action_type::text,'.',' ') label,actor.display_name actor,NULL::text reason
  FROM public.activity_events ev LEFT JOIN public.users actor ON actor.id=ev.actor_user_id
  WHERE ev.actor_user_id=$1 OR ev.website_id IN (
    SELECT membership.website_id FROM public.website_memberships membership
    WHERE membership.user_id=$1 AND membership.role='owner')

  UNION ALL
  SELECT event.id::text,'editing_access','editing_access',event.occurred_at,
    'Editing access '||CASE WHEN event.previous_state THEN 'enabled' ELSE 'disabled' END||' → '||CASE WHEN event.new_state THEN 'enabled' ELSE 'disabled' END,
    admin.display_name,event.reason
  FROM public.customer_editing_access_audit_events event JOIN public.users admin ON admin.id=event.admin_user_id
  WHERE event.customer_id=$1

  UNION ALL
  SELECT payment.id::text,'cash_payment','cash_payment',payment.paid_at,
    'Cash payment recorded: '||btrim(payment.currency)||' '||CASE WHEN position('.' in payment.amount::text)>0 THEN trim(trailing '.' from trim(trailing '0' from payment.amount::text)) ELSE payment.amount::text END,admin.display_name,payment.note
  FROM public.admin_cash_payments payment JOIN public.users admin ON admin.id=payment.accepted_by_user_id
  WHERE payment.customer_id=$1

  UNION ALL
  SELECT payment.id::text,'payment_submission','payment_submission',payment.submitted_at,
    payment.method::text||' payment submitted',NULL::text,NULL::text
  FROM public.customer_payment_requests payment WHERE payment.customer_id=$1

  UNION ALL
  SELECT payment.id::text,'payment_review','payment_review',payment.reviewed_at,
    payment.method::text||' payment '||payment.status::text,reviewer.display_name,payment.rejection_reason
  FROM public.customer_payment_requests payment LEFT JOIN public.users reviewer ON reviewer.id=payment.reviewed_by_user_id
  WHERE payment.customer_id=$1 AND payment.reviewed_at IS NOT NULL

  UNION ALL
  SELECT request.id::text,'plan_request','plan_request',request.created_at,
    'Plan request: '||request.current_plan_key||' to '||request.requested_plan_key,NULL::text,NULL::text
  FROM public.customer_plan_change_requests request WHERE request.customer_id=$1

  UNION ALL
  SELECT request.id::text,'plan_decision','plan_decision',request.decided_at,
    'Plan request '||request.status::text,reviewer.display_name,request.decision_reason
  FROM public.customer_plan_change_requests request LEFT JOIN public.users reviewer ON reviewer.id=request.decided_by_user_id
  WHERE request.customer_id=$1 AND request.decided_at IS NOT NULL

  UNION ALL
  SELECT customer.id::text,'account_created','account_created',customer.created_at,'Customer account created',NULL::text,life.acquisition_type::text
  FROM public.users customer LEFT JOIN public.customer_lifecycles life ON life.customer_id=customer.id
  WHERE customer.id=$1 AND customer.platform_role='client'

  UNION ALL
  SELECT event.id::text,'account_audit','account_audit',event.occurred_at,
    customer.display_name||' account '||event.event_type,actor.display_name,event.reason
  FROM public.customer_account_audit_events event JOIN public.users customer ON customer.id=event.customer_id
  LEFT JOIN public.users actor ON actor.id=event.actor_user_id WHERE event.customer_id=$1

  UNION ALL
  SELECT event.id::text,'subscription_event',event.event_type::text,event.occurred_at,
    CASE event.event_type
      WHEN 'activated' THEN 'Subscription activated' WHEN 'renewed' THEN 'Subscription renewed'
      WHEN 'upgraded' THEN 'Subscription upgraded' WHEN 'grace_started' THEN 'Paid subscription grace period started'
      WHEN 'expired' THEN 'Paid subscription expired' WHEN 'business_plus_activated' THEN 'Business Plus activated'
      WHEN 'business_plus_deactivated' THEN 'Business Plus deactivated' WHEN 'business_plus_reactivated' THEN 'Business Plus reactivated'
      WHEN 'cancellation_scheduled' THEN 'Subscription cancellation scheduled' WHEN 'cancellation_reactivated' THEN 'Subscription renewal reactivated'
      WHEN 'downgrade_scheduled' THEN 'Plan downgrade scheduled' WHEN 'downgrade_cancelled' THEN 'Scheduled downgrade cancelled'
      WHEN 'downgraded' THEN 'Scheduled plan downgrade completed' WHEN 'billing_period_switch_scheduled' THEN 'Billing-period change scheduled'
      WHEN 'billing_period_switched' THEN 'Next-renewal billing preference changed' WHEN 'plan_changed' THEN 'Plan changed'
      WHEN 'period_recorded' THEN 'Subscription period recorded' WHEN 'trial_granted' THEN 'Trial granted'
      WHEN 'trial_regranted' THEN 'Trial regranted' WHEN 'trial_expired' THEN 'Trial expired'
      WHEN 'trial_converted' THEN 'Trial converted to paid subscription' ELSE event.event_type::text END,
    NULL::text,CASE WHEN event.actor_customer_user_id=event.customer_id THEN event.reason END
  FROM public.customer_subscription_events event WHERE event.customer_id=$1

  UNION ALL
  SELECT assignment.id::text,'plan_assignment','plan_changed',assignment.occurred_at,'Plan changed',NULL::text,NULL::text
  FROM public.customer_plan_assignment_events assignment WHERE assignment.customer_id=$1 AND NOT EXISTS (
    SELECT 1 FROM public.customer_subscription_events event WHERE event.customer_id=assignment.customer_id AND event.plan_change_request_id=assignment.request_id)

  UNION ALL
  SELECT period.id::text,'subscription_period','period_recorded',period.started_at,'Subscription period recorded',NULL::text,NULL::text
  FROM public.customer_subscription_periods period WHERE period.customer_id=$1 AND period.source_event_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM public.customer_subscription_event_period_links link WHERE link.period_id=period.id)

  UNION ALL
  SELECT trial.id::text,'trial_audit',CASE trial.action WHEN 'granted' THEN 'trial_granted' WHEN 'regranted' THEN 'trial_regranted'
      WHEN 'expired' THEN 'trial_expired' ELSE 'trial_converted' END,trial.occurred_at,
    CASE trial.action WHEN 'granted' THEN 'Trial granted' WHEN 'regranted' THEN 'Trial regranted'
      WHEN 'expired' THEN 'Trial expired' ELSE 'Trial converted to paid subscription' END,
    admin.display_name,NULL::text
  FROM public.customer_trial_audit_events trial LEFT JOIN public.users admin ON admin.id=trial.admin_user_id
  WHERE trial.customer_id=$1
), activity AS (
  SELECT raw_activity.*,substring(raw_activity.label from '^[^ :]+' ) AS category,
    raw_activity.source||':'||raw_activity.event_id||':'||raw_activity.event_type AS id
  FROM raw_activity
), filtered AS (
  SELECT * FROM activity
  WHERE ($2::text IS NULL OR strpos(lower(label),lower($2))>0 OR strpos(lower(COALESCE(actor,'')),lower($2))>0 OR strpos(lower(COALESCE(reason,'')),lower($2))>0)
    AND ($3::text IS NULL OR category=$3)
    AND ($4::timestamptz IS NULL OR occurred_at >= $4)
    AND ($5::timestamptz IS NULL OR occurred_at < $5)
), page AS (
  SELECT * FROM filtered ORDER BY occurred_at DESC,source ASC,event_id DESC,event_type ASC LIMIT $6 OFFSET $7
), category_list AS (
  SELECT DISTINCT category FROM activity WHERE category IS NOT NULL ORDER BY category
)
SELECT (SELECT count(*)::int FROM filtered) AS total_items,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',page.id,'source',page.source,'category',page.category,'label',page.label,'actor',page.actor,'reason',page.reason,'occurredAt',to_char(page.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'website',CASE WHEN page.source='activity' THEN (SELECT jsonb_build_object('id',website.id,'slug',website.slug) FROM public.activity_events website_event JOIN public.websites website ON website.id=website_event.website_id WHERE website_event.id::text=page.event_id) ELSE NULL END)
    ORDER BY occurred_at DESC,source ASC,event_id DESC,event_type ASC) FROM page),'[]'::jsonb) AS events,
  COALESCE((SELECT jsonb_agg(category ORDER BY category) FROM category_list),'[]'::jsonb) AS categories`;

export async function listAdminCustomerActivity(customerId: string, queryInput: unknown, getPool: GetPool) {
  const query = AdminCustomerActivityQuerySchema.parse(queryInput);
  const client = await getPool().connect();
  try {
    const exists = await client.query("SELECT 1 FROM public.users WHERE id=$1 AND platform_role='client'", [customerId]);
    if (!exists.rowCount) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
    const from = query.from ?? null;
    const to = query.to ?? null;
    const result = await client.query<{ total_items: number | string; events: unknown; categories: unknown }>(customerActivitySql,
      [customerId, query.q || null, query.category ?? null, from, to, query.limit, query.offset]);
    const row = result.rows[0];
    const totalItems = Number(row?.total_items ?? 0);
    const events = Array.isArray(row?.events) ? row.events : [];
    const categories = Array.isArray(row?.categories) ? row.categories : [];
    const page = Math.floor(query.offset / query.limit) + 1;
    const totalPages = Math.ceil(totalItems / query.limit);
    return AdminCustomerActivityResponseSchema.parse({
      events, categories, page, pageSize: query.limit, totalItems, totalPages,
      hasNext: query.offset + query.limit < totalItems,
      hasPrevious: query.offset > 0 && totalItems > 0,
    });
  } finally { client.release(); }
}

export { customerActivitySql };
