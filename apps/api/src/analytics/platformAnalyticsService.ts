import { PlatformAnalyticsQuerySchema, PlatformAnalyticsSchema, type PlatformAnalyticsRangeSchema } from "@habesha/contracts";
import type { z } from "zod";
import type { ManagedDatabasePool } from "../database/pool.js";

type Range = z.infer<typeof PlatformAnalyticsRangeSchema>;
type AnalyticsQuery = z.infer<typeof PlatformAnalyticsQuerySchema>;
const number = (value: unknown) => Number(value ?? 0);
const iso = (value: unknown) => value ? new Date(value as Date | string).toISOString() : null;

/** All figures are database aggregates; no customer or payment rows are loaded into memory. */
export async function getPlatformAnalytics(input: Range | AnalyticsQuery, pool: Pick<ManagedDatabasePool, "connect">) {
  const query = PlatformAnalyticsQuerySchema.parse(typeof input === "string" ? { range: input } : input);
  const { range, startDate, endDate } = query;
  const client = await pool.connect();
  try {
    const period = await client.query<Record<string, unknown>>(`WITH clock AS (SELECT transaction_timestamp() AS now), bounds AS (
      SELECT now, CASE $1::text
        WHEN '7d' THEN date_trunc('day', now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '6 days'
        WHEN '30d' THEN date_trunc('day', now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '29 days'
        WHEN '90d' THEN date_trunc('day', now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '89 days'
        WHEN 'year' THEN (date_trunc('year', now AT TIME ZONE 'UTC') - interval '1 year') AT TIME ZONE 'UTC'
        WHEN 'custom' THEN $2::date::timestamp AT TIME ZONE 'UTC'
        ELSE (SELECT min(event_at) FROM (
          SELECT min(created_at) AS event_at FROM public.users WHERE platform_role='client'
          UNION ALL SELECT min(created_at) FROM public.websites
          UNION ALL SELECT min(reviewed_at) FROM public.customer_payment_requests WHERE status='approved'
          UNION ALL SELECT min(paid_at) FROM public.admin_cash_payments
        ) historical)
      END AS start,
      CASE $1::text
        WHEN 'year' THEN date_trunc('year', now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        WHEN 'custom' THEN ($3::date + 1)::timestamp AT TIME ZONE 'UTC'
        ELSE date_trunc('day', now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '1 day'
      END AS end_at FROM clock
    ) SELECT COALESCE(start, now) AS start, end_at,
      CASE WHEN $1::text='all' THEN 'month' ELSE 'day' END AS bucket FROM bounds`, [range, startDate ?? null, endDate ?? null]);
    const p = period.rows[0]!;
    const start = iso(p.start);
    const end = iso(p.end_at)!;
    const bucket = String(p.bucket) as "day" | "month";
    const counts = await client.query<Record<string, unknown>>(`SELECT
        (SELECT count(*) FROM public.users WHERE platform_role='client') customers,
        (SELECT count(*) FROM public.users WHERE platform_role='client' AND is_active=true AND id IN (SELECT customer_id FROM public.customer_lifecycles WHERE activation_state IS DISTINCT FROM 'invited')) active,
        (SELECT count(*) FROM public.customer_lifecycles l JOIN public.users u ON u.id=l.customer_id WHERE u.platform_role='client' AND l.activation_state='invited') invited,
        (SELECT count(*) FROM public.users WHERE platform_role='client' AND created_at >= $1::timestamptz AND created_at < $2::timestamptz) new_customers,
        (SELECT count(*) FROM public.websites) websites,
        (SELECT count(*) FROM public.websites WHERE published_version_id IS NOT NULL) published,
        (SELECT count(*) FROM public.websites WHERE published_version_id IS NULL) unpublished,
        (SELECT count(*) FROM public.websites WHERE status='suspended') suspended,
        (SELECT count(*) FROM public.websites WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz) created_websites`, [start, end]);
    const trend = await client.query<Record<string, unknown>>(`WITH bounds AS (SELECT $1::timestamptz start_at,$2::timestamptz end_at,$3::text range), bucketed AS (
        SELECT date_trunc(CASE WHEN range='all' THEN 'month' ELSE 'day' END, ts AT TIME ZONE 'UTC') AS b, kind, currency, amount FROM (
          SELECT created_at ts,'customer' kind,NULL::text currency,0::numeric amount FROM public.users WHERE platform_role='client'
          UNION ALL SELECT created_at,'website',NULL::text,0::numeric FROM public.websites
          UNION ALL SELECT reviewed_at,'revenue',btrim(currency)::text,amount FROM public.customer_payment_requests WHERE status='approved' AND reviewed_at IS NOT NULL
          UNION ALL SELECT paid_at,'revenue',btrim(currency)::text,amount FROM public.admin_cash_payments
        ) events,bounds WHERE ts >= start_at AND ts < end_at
      ), grouped AS (SELECT b, count(*) FILTER(WHERE kind='customer') customers,count(*) FILTER(WHERE kind='website') websites,currency,sum(amount) revenue FROM bucketed GROUP BY b,currency), days AS (
        SELECT generate_series(date_trunc(CASE WHEN $3='all' THEN 'month' ELSE 'day' END,$1::timestamptz AT TIME ZONE 'UTC'),date_trunc(CASE WHEN $3='all' THEN 'month' ELSE 'day' END,(($2::timestamptz - interval '1 microsecond') AT TIME ZONE 'UTC')),CASE WHEN $3='all' THEN interval '1 month' ELSE interval '1 day' END) b
      ) SELECT to_char(days.b,'YYYY-MM-DD') date,COALESCE(max(grouped.customers),0)::int customers,COALESCE(max(grouped.websites),0)::int websites,COALESCE(jsonb_agg(jsonb_build_object('currency',grouped.currency,'amount',grouped.revenue) ORDER BY grouped.currency) FILTER(WHERE grouped.currency IS NOT NULL), '[]'::jsonb) revenue FROM days LEFT JOIN grouped ON grouped.b=days.b GROUP BY days.b ORDER BY days.b`, [start, end, range]);
    const subs = await client.query<Record<string, unknown>>(`SELECT
        count(*) FILTER(WHERE l.subscription_state='active' AND a.plan_key='free' AND l.subscription_expires_at>transaction_timestamp()) essential,
        count(*) FILTER(WHERE l.subscription_state='active' AND a.plan_key='basic' AND l.subscription_expires_at>transaction_timestamp()) professional,
        count(*) FILTER(WHERE l.subscription_state='active' AND a.plan_key='premium') business_plus,
        count(*) FILTER(WHERE a.plan_key IN ('free','basic') AND (l.subscription_state='grace' OR (l.subscription_state='active' AND l.subscription_expires_at<=transaction_timestamp() AND l.subscription_expires_at+interval '168 hours'>transaction_timestamp()))) in_grace,
        count(*) FILTER(WHERE a.plan_key IN ('free','basic') AND (l.subscription_state='expired' OR (l.subscription_state='active' AND l.subscription_expires_at<=transaction_timestamp()))) expired_annual,
        count(*) FILTER(WHERE l.subscription_state='manually_deactivated' AND a.plan_key='premium') deactivated_plus,
        count(*) FILTER(WHERE l.subscription_state='active' AND a.plan_key IN ('free','basic') AND l.subscription_expires_at>transaction_timestamp() AND l.subscription_expires_at<=transaction_timestamp()+interval '30 days') approaching,
        (SELECT count(*) FROM public.customer_plan_change_requests WHERE status='pending') pending_changes,
        (SELECT count(*) FROM public.customer_subscription_events WHERE event_type IN ('activated','business_plus_activated','business_plus_reactivated') AND occurred_at >= $1::timestamptz AND occurred_at < $2::timestamptz) activations,
        (SELECT count(*) FROM public.customer_subscription_events WHERE event_type='renewed' AND occurred_at >= $1::timestamptz AND occurred_at < $2::timestamptz) renewals,
        (SELECT count(DISTINCT id) FROM public.customer_subscription_events WHERE event_type='cancellation_scheduled' AND occurred_at >= $1::timestamptz AND occurred_at < $2::timestamptz) cancellations
        FROM public.customer_lifecycles l JOIN public.customer_plan_assignments a ON a.user_id=l.customer_id JOIN public.users u ON u.id=l.customer_id WHERE u.platform_role='client'`, [start, end]);
    const revenues = await client.query<Record<string, unknown>>(`WITH bounds AS (
        SELECT $1::timestamptz current_start,$2::timestamptz current_end,
          $1::timestamptz-($2::timestamptz-$1::timestamptz) previous_start,$1::timestamptz previous_end
      ), verified_periods AS (
        SELECT p.id,p.plan_key,p.method,btrim(p.currency)::text currency,p.amount,p.reviewed_at verified_at,CASE WHEN p.reviewed_at>=bounds.current_start THEN 'current' ELSE 'previous' END period FROM public.customer_payment_requests p CROSS JOIN bounds WHERE p.status='approved' AND p.reviewed_at >= bounds.previous_start AND p.reviewed_at < bounds.current_end
        UNION ALL
        SELECT c.id,c.plan_key,'cash'::text,btrim(c.currency)::text,c.amount,c.paid_at,CASE WHEN c.paid_at>=bounds.current_start THEN 'current' ELSE 'previous' END FROM public.admin_cash_payments c CROSS JOIN bounds WHERE c.paid_at >= bounds.previous_start AND c.paid_at < bounds.current_end
      ), verified AS (SELECT id,plan_key,method,currency,amount,verified_at FROM verified_periods WHERE period='current')
      SELECT (SELECT count(*) FROM verified) payments,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('currency',currency,'amount',avg_amount) ORDER BY currency),'[]'::jsonb) FROM (SELECT currency,avg(amount)::numeric(14,2) avg_amount FROM verified GROUP BY currency) a) averages,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('currency',currency,'amount',total) ORDER BY currency),'[]'::jsonb) FROM (SELECT currency,sum(amount)::numeric(14,2) total FROM verified GROUP BY currency) t) totals,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('plan',plan_key,'currency',currency,'amount',total,'payments',payments) ORDER BY plan_key,currency),'[]'::jsonb) FROM (SELECT plan_key,currency,sum(amount)::numeric(14,2) total,count(*)::int payments FROM verified GROUP BY plan_key,currency) t) by_plan,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('method',method,'currency',currency,'amount',total,'payments',payments) ORDER BY method,currency),'[]'::jsonb) FROM (SELECT method,currency,sum(amount)::numeric(14,2) total,count(*)::int payments FROM verified GROUP BY method,currency) t) by_method,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('currency',currency,'current',current_amount,'previous',previous_amount) ORDER BY currency),'[]'::jsonb) FROM (SELECT currency,COALESCE(sum(amount) FILTER(WHERE period='current'),0)::numeric(14,2) current_amount,COALESCE(sum(amount) FILTER(WHERE period='previous'),0)::numeric(14,2) previous_amount FROM verified_periods GROUP BY currency) comparison) comparison` , [start, end]);
    const paymentPerformanceResult = await client.query<Record<string, unknown>>(`SELECT
        count(*) FILTER(WHERE status='pending' AND created_at >= $1::timestamptz AND created_at < $2::timestamptz)::int pending,
        count(*) FILTER(WHERE status='approved' AND reviewed_at >= $1::timestamptz AND reviewed_at < $2::timestamptz)::int approved,
        count(*) FILTER(WHERE status='rejected' AND reviewed_at >= $1::timestamptz AND reviewed_at < $2::timestamptz)::int rejected
      FROM public.customer_payment_requests`, [start, end]);
    const activity = await client.query<Record<string, unknown>>(`SELECT id,actor,action,resource,resource_id,occurred_at FROM (
        SELECT ev.id,u.display_name actor,ev.action_type action,'website'::text resource,ev.website_id::text resource_id,ev.occurred_at FROM public.activity_events ev LEFT JOIN public.users u ON u.id=ev.actor_user_id
        UNION ALL SELECT u.id,u.display_name,'customer.registered','customer',u.id::text,u.created_at FROM public.users u WHERE u.platform_role='client'
        UNION ALL SELECT e.id,u.display_name,'subscription.'||e.event_type,'subscription',e.customer_id::text,e.occurred_at FROM public.customer_subscription_events e LEFT JOIN public.users u ON u.id=e.customer_id
        UNION ALL SELECT e.id,u.display_name,'payment.'||e.action,'payment',e.payment_request_id::text,e.occurred_at FROM public.payment_audit_events e LEFT JOIN public.users u ON u.id=e.admin_user_id
      ) recent ORDER BY occurred_at DESC,id DESC LIMIT 15`);
    const count = counts.rows[0] ?? {};
    const subscription = subs.rows[0] ?? {};
    const rev = revenues.rows[0] ?? {};
    const paymentPerformanceRow = paymentPerformanceResult.rows[0] ?? {};
    const approvedPayments = number(paymentPerformanceRow.approved);
    const rejectedPayments = number(paymentPerformanceRow.rejected);
    const decidedPayments = approvedPayments + rejectedPayments;
    const trendRows = trend.rows.map((row) => ({ date: String(row.date), customers: number(row.customers), websites: number(row.websites), revenue: Array.isArray(row.revenue) ? row.revenue : [] }));
    const distribution = [{ plan: "Essential", customers: number(subscription.essential) }, { plan: "Professional", customers: number(subscription.professional) }, { plan: "Business Plus", customers: number(subscription.business_plus) }];
    return PlatformAnalyticsSchema.parse({
      range, period: { start, end, timezone: "UTC", bucket },
      customers: { total: number(count.customers), active: number(count.active), invited: number(count.invited), newInPeriod: number(count.new_customers), trend: trendRows },
      websites: { total: number(count.websites), published: number(count.published), unpublished: number(count.unpublished), suspended: number(count.suspended), createdInPeriod: number(count.created_websites), trend: trendRows },
      subscriptions: { essential: distribution[0]!.customers, professional: distribution[1]!.customers, businessPlus: distribution[2]!.customers, inGrace: number(subscription.in_grace), expiredAnnual: number(subscription.expired_annual), manuallyDeactivatedBusinessPlus: number(subscription.deactivated_plus), approachingExpiration: number(subscription.approaching), pendingPlanChanges: number(subscription.pending_changes), activationsInPeriod: number(subscription.activations), renewalsInPeriod: number(subscription.renewals), cancellationsInPeriod: number(subscription.cancellations), distribution },
      revenue: { verifiedPayments: number(rev.payments), averageByCurrency: rev.averages ?? [], totalByCurrency: rev.totals ?? [], byPlan: rev.by_plan ?? [], byMethod: rev.by_method ?? [], comparisonByCurrency: (Array.isArray(rev.comparison) ? rev.comparison : []).map((row: { currency: string; current: number; previous: number }) => { const current = number(row.current); const previous = number(row.previous); return { currency: String(row.currency), current, previous, changePercent: previous === 0 ? null : Math.round(((current - previous) / previous) * 10_000) / 100 }; }), trend: trendRows.flatMap((r) => r.revenue.map((item: { currency: string; amount: number }) => ({ date: r.date, ...item }))) },
      paymentPerformance: { pending: number(paymentPerformanceRow.pending), approved: approvedPayments, rejected: rejectedPayments, approvalRate: decidedPayments === 0 ? null : Math.round((approvedPayments / decidedPayments) * 10_000) / 100 },
      activity: activity.rows.map((event) => ({ id: String(event.id), actor: event.actor === null ? null : String(event.actor), action: String(event.action), resource: String(event.resource), resourceId: String(event.resource_id), occurredAt: new Date(event.occurred_at as Date | string).toISOString() })),
    });
  } finally { client.release(); }
}
