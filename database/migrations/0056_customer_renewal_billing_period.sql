-- Mutable billing preference for the next renewal. The current period's
-- billing_period remains an immutable historical snapshot.
ALTER TABLE public.customer_subscriptions
  ADD COLUMN renewal_billing_period text;

UPDATE public.customer_subscriptions subscription
SET renewal_billing_period = CASE
  WHEN COALESCE(subscription.scheduled_billing_period, period.billing_period) = 'monthly' THEN 'monthly'
  WHEN COALESCE(subscription.scheduled_billing_period, period.billing_period) IN ('annual','yearly') THEN 'annual'
  WHEN COALESCE(subscription.scheduled_billing_period, period.billing_period) = 'manual' OR subscription.plan_key = 'premium' THEN 'manual'
  ELSE NULL
END
FROM public.customer_subscription_periods period
WHERE period.id = subscription.current_period_id
  AND period.subscription_id = subscription.id;

UPDATE public.customer_subscriptions
SET renewal_billing_period = 'manual'
WHERE plan_key = 'premium' AND renewal_billing_period IS NULL;

ALTER TABLE public.customer_subscriptions
  ADD CONSTRAINT customer_subscriptions_renewal_billing_period_check
  CHECK (renewal_billing_period IS NULL OR renewal_billing_period IN ('monthly','annual','manual'));
