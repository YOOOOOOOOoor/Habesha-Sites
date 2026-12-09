-- Keep the stable `free` identity for existing customers, now presented as Essential.
-- New unpaid registrations use a separate private legacy default to avoid paid entitlements.
ALTER TABLE public.customer_plans DROP CONSTRAINT customer_plans_key_check;
ALTER TABLE public.customer_plans ADD CONSTRAINT customer_plans_key_check
  CHECK (plan_key IN ('free','basic','premium','legacy_free'));
ALTER TABLE public.customer_plans ADD COLUMN is_public boolean NOT NULL DEFAULT true;

INSERT INTO public.customer_plans(plan_key,display_name,website_limit,is_active,is_public)
SELECT 'legacy_free','Unpaid draft',website_limit,false,false FROM public.customer_plans WHERE plan_key='free'
ON CONFLICT(plan_key) DO NOTHING;

UPDATE public.customer_plans SET display_name='Essential',is_active=true,is_public=true WHERE plan_key='free';
UPDATE public.customer_plans SET display_name='Professional',is_active=true,is_public=true WHERE plan_key='basic';
UPDATE public.customer_plans SET display_name='Business Plus',is_active=true,is_public=true WHERE plan_key='premium';
UPDATE public.customer_plans SET is_active=false,is_public=false WHERE plan_key='legacy_free';

INSERT INTO public.customer_plan_entitlements(plan_key,feature_key,value)
SELECT 'legacy_free',feature_key,value FROM public.customer_plan_entitlements WHERE plan_key='free'
ON CONFLICT(plan_key,feature_key) DO NOTHING;
-- Essential follows the old Basic feature decisions; preserve the old Free row under legacy_free.
UPDATE public.customer_plan_entitlements SET value='true'::jsonb WHERE plan_key='free' AND feature_key='custom_pages';
UPDATE public.customer_plan_entitlements SET value='false'::jsonb WHERE plan_key='free' AND feature_key IN ('remove_branding','visitor_analytics','customer_reviews');
UPDATE public.customer_plan_entitlements SET value='true'::jsonb WHERE plan_key='free' AND feature_key='advanced_design';

ALTER TABLE public.customer_plan_assignments ALTER COLUMN plan_key SET DEFAULT 'legacy_free';
CREATE OR REPLACE FUNCTION public.assign_free_plan_to_new_customer() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.platform_role='client' THEN
    INSERT INTO public.customer_plan_assignments(user_id,plan_key) VALUES(NEW.id,'legacy_free')
    ON CONFLICT(user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE public.customer_plan_visibility_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  previous_is_public boolean NOT NULL,
  is_public boolean NOT NULL,
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_plan_visibility_audit_recent ON public.customer_plan_visibility_audit_events(occurred_at DESC,id DESC);
CREATE FUNCTION public.reject_customer_plan_visibility_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer plan visibility audit events are immutable'; END;
$$;
CREATE TRIGGER customer_plan_visibility_audit_immutable BEFORE UPDATE OR DELETE ON public.customer_plan_visibility_audit_events
FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_visibility_audit_mutation();

-- The old Free price was not a paid product. Keep its record/history but disable it.
UPDATE public.customer_plan_prices SET is_active=false,updated_at=clock_timestamp() WHERE plan_key='free';
-- Initial amounts are staged inactive until an administrator supplies the actual billing period.
INSERT INTO public.customer_plan_prices(plan_key,currency,billing_period,amount,is_active,created_by_user_id,updated_by_user_id)
SELECT p.plan_key,'ETB','configure_period',p.amount,false,u.id,u.id
FROM (VALUES ('free',100::numeric),('basic',300::numeric),('premium',500::numeric)) AS p(plan_key,amount)
CROSS JOIN LATERAL (SELECT id FROM public.users WHERE platform_role='admin' ORDER BY created_at,id LIMIT 1) u
WHERE NOT EXISTS (SELECT 1 FROM public.customer_plan_prices existing WHERE existing.plan_key=p.plan_key AND existing.currency='ETB' AND existing.billing_period='configure_period');

-- Old unresolved Free requests must not become purchase requests for Essential.
UPDATE public.customer_plan_change_requests SET status='closed',closed_at=clock_timestamp(),close_reason='Closed during plan catalog transition; submit a new request for Essential.'
WHERE requested_plan_key='free' AND status IN ('pending','awaiting_payment');
UPDATE public.customer_payment_requests SET status='rejected',reviewed_at=clock_timestamp(),rejection_reason='Closed during plan catalog transition; submit a new request for Essential.'
WHERE plan_key='free' AND status='pending';
