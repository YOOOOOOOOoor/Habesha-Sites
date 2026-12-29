/** Shared lifecycle clauses used by public access and customer access explanations. */
export const PUBLIC_ACCOUNT_ACTIVE_SQL = `EXISTS (SELECT 1 FROM public.users account WHERE account.id=lifecycle.customer_id AND account.is_active=true)`;
export const PUBLIC_PAID_SUBSCRIPTION_ACCESS_SQL = `lifecycle.subscription_state='active'
      AND (lifecycle.subscription_expires_at IS NULL OR lifecycle.subscription_expires_at>transaction_timestamp())`;
export const PUBLIC_PAID_GRACE_ACCESS_SQL = `lifecycle.subscription_state IN ('active','grace')
      AND lifecycle.subscription_expires_at<=transaction_timestamp()
      AND lifecycle.subscription_expires_at+interval '168 hours'>transaction_timestamp()
      AND NOT EXISTS (SELECT 1 FROM public.customer_subscriptions subscription
        WHERE subscription.customer_id=lifecycle.customer_id AND subscription.plan_key='test_plan')`;
export const PUBLIC_ADMIN_TRIAL_ACCESS_SQL = `lifecycle.trial_state='active'
      AND lifecycle.trial_expires_at>transaction_timestamp()`;

/** Shared eligibility predicate used by public HTML, discovery, and media delivery. */
export const PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL = `(
  ${PUBLIC_ACCOUNT_ACTIVE_SQL}
  AND (
    (${PUBLIC_PAID_SUBSCRIPTION_ACCESS_SQL})
    OR
    (${PUBLIC_PAID_GRACE_ACCESS_SQL})
    OR
    (${PUBLIC_ADMIN_TRIAL_ACCESS_SQL})
    OR EXISTS (SELECT 1 FROM public.customer_subscriptions website_subscription
      JOIN public.customer_subscription_periods website_period
        ON website_period.id=website_subscription.current_period_id AND website_period.subscription_id=website_subscription.id
      WHERE website_subscription.website_id=site.id AND website_subscription.customer_id=lifecycle.customer_id
        AND website_subscription.status IN ('active','grace')
        AND (website_period.ends_at IS NULL OR website_period.ends_at>transaction_timestamp()))
  )
)`;

export const PUBLIC_WEBSITE_ACCESS_SQL = `(site.status='active'
  AND (site.expires_at IS NULL OR site.expires_at>transaction_timestamp())
  AND ${PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL})`;
