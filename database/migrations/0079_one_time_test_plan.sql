-- Add a private, administrator-granted ten-minute plan that snapshots
-- Business Plus features at each activation. No existing assignment or
-- subscription history is rewritten by this migration.
ALTER TABLE public.customer_plans
  DROP CONSTRAINT customer_plans_key_check;
ALTER TABLE public.customer_plans
  ADD CONSTRAINT customer_plans_key_check
  CHECK (plan_key IN ('free','basic','premium','legacy_free','test_plan'));

INSERT INTO public.customer_plans(plan_key,display_name,website_limit,is_active,is_public)
SELECT 'test_plan','Test Plan',source.website_limit,true,false
FROM public.customer_plans source
WHERE source.plan_key='premium';

INSERT INTO public.customer_plan_entitlements(plan_key,feature_key,value)
SELECT 'test_plan',feature_key,value
FROM public.customer_plan_entitlements
WHERE plan_key='premium';

INSERT INTO public.customer_plan_configuration_versions
  (plan_key,version_number,display_name,website_limit,feature_snapshot,provenance)
SELECT 'test_plan',1,'Test Plan',configuration.website_limit,configuration.feature_snapshot,'cutover_current'
FROM public.customer_plans plan
JOIN public.customer_plan_configuration_versions configuration
  ON configuration.id=plan.current_configuration_version_id
WHERE plan.plan_key='premium';

UPDATE public.customer_plans test_plan
SET current_configuration_version_id=configuration.id
FROM public.customer_plan_configuration_versions configuration
WHERE test_plan.plan_key='test_plan'
  AND configuration.plan_key='test_plan'
  AND configuration.version_number=1;

ALTER TABLE public.customer_subscription_events
  DROP CONSTRAINT customer_subscription_events_event_type_check;
ALTER TABLE public.customer_subscription_events
  ADD CONSTRAINT customer_subscription_events_event_type_check
  CHECK (event_type IN ('activated','renewed','upgraded','grace_started','expired',
    'business_plus_activated','business_plus_deactivated','business_plus_reactivated',
    'cancellation_scheduled','cancellation_reactivated','downgrade_scheduled',
    'downgrade_cancelled','downgraded','billing_period_switch_scheduled',
    'billing_period_switched','test_plan_granted'));

-- A single immutable row per customer is the durable once-ever grant guard.
CREATE TABLE public.customer_test_plan_grants (
  customer_id uuid PRIMARY KEY REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_key text NOT NULL DEFAULT 'test_plan' CHECK(plan_key='test_plan'),
  granted_by_admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  subscription_event_id uuid NOT NULL UNIQUE,
  subscription_period_id uuid NOT NULL UNIQUE,
  granted_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_test_plan_grants_event_fk
    FOREIGN KEY(subscription_event_id,customer_id,plan_key)
    REFERENCES public.customer_subscription_events(id,customer_id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_test_plan_grants_period_fk
    FOREIGN KEY(subscription_period_id,customer_id,plan_key)
    REFERENCES public.customer_subscription_periods(id,customer_id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_test_plan_grants_exact_duration
    CHECK (expires_at=granted_at+interval '10 minutes'),
  CONSTRAINT customer_test_plan_grants_period_order
    CHECK (expires_at>granted_at)
);

CREATE FUNCTION public.reject_customer_test_plan_grant_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Test Plan grants are immutable and may only be granted once';
END;
$$;
CREATE TRIGGER customer_test_plan_grants_immutable
  BEFORE UPDATE OR DELETE ON public.customer_test_plan_grants
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_test_plan_grant_mutation();

GRANT SELECT, INSERT ON public.customer_test_plan_grants TO habesha_sites_app;
