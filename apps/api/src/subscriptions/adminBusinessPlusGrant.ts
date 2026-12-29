import type { DatabaseQueryExecutor } from "../database/pool.js";

export type AdminBusinessPlusGrantStatus = {
  lifecycleState: string;
  inPaidWindow: boolean;
  hasAdminGrant: boolean;
  currentPeriodIsAdminGrant: boolean;
};

/** Identifies grants from the immutable activation event and canonical period. */
export async function getAdminBusinessPlusGrantStatus(tx: DatabaseQueryExecutor, customerId: string) {
  const result = await tx.query<AdminBusinessPlusGrantStatus>(
    `SELECT lifecycle.subscription_state AS "lifecycleState",
       (lifecycle.subscription_state IN ('active','grace') AND lifecycle.subscription_expires_at IS NOT NULL
         AND lifecycle.subscription_expires_at+interval '168 hours'>transaction_timestamp()) AS "inPaidWindow",
       EXISTS(SELECT 1 FROM public.customer_subscription_events event
         WHERE event.customer_id=$1 AND event.plan_key='premium'
           AND event.event_type IN ('business_plus_activated','business_plus_reactivated')
           AND event.actor_admin_user_id IS NOT NULL AND event.website_id IS NULL) AS "hasAdminGrant",
       EXISTS(SELECT 1 FROM public.customer_subscriptions subscription
         JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
         JOIN public.customer_subscription_events event ON event.id=period.source_event_id
         WHERE subscription.customer_id=$1 AND subscription.website_id IS NULL AND subscription.plan_key='premium'
           AND period.plan_key='premium' AND period.source_kind='manual'
           AND event.event_type IN ('business_plus_activated','business_plus_reactivated')
           AND event.actor_admin_user_id IS NOT NULL AND event.website_id IS NULL) AS "currentPeriodIsAdminGrant"
     FROM public.customer_lifecycles lifecycle WHERE lifecycle.customer_id=$1`, [customerId]);
  return result.rows[0] ?? null;
}

export function isAdminBusinessPlusGrantInPaidWindow(status: AdminBusinessPlusGrantStatus | null) {
  return Boolean(status?.currentPeriodIsAdminGrant && status.inPaidWindow);
}
