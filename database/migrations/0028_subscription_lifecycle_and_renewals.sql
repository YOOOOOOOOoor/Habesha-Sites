-- Add an account-level subscription period without rewriting existing assignments or payment history.
ALTER TABLE public.customer_lifecycles
  ADD COLUMN subscription_started_at timestamptz,
  ADD COLUMN subscription_expires_at timestamptz;

ALTER TABLE public.customer_lifecycles
  DROP CONSTRAINT customer_lifecycles_subscription_state_check;
ALTER TABLE public.customer_lifecycles
  ADD CONSTRAINT customer_lifecycles_subscription_state_check
  CHECK (subscription_state IN ('awaiting_payment','active','expired','cancelled','manually_deactivated'));
ALTER TABLE public.customer_lifecycles
  ADD CONSTRAINT customer_lifecycles_subscription_period_check
  CHECK (subscription_expires_at IS NULL OR
    (subscription_started_at IS NOT NULL AND subscription_expires_at > subscription_started_at));
CREATE INDEX customer_lifecycles_subscription_expiry_idx
  ON public.customer_lifecycles(subscription_expires_at)
  WHERE subscription_state='active' AND subscription_expires_at IS NOT NULL;

-- Existing annual activations already carry an assignment timestamp. Use it to
-- establish their original 12-month term; manual Business Plus remains open-ended.
UPDATE public.customer_lifecycles lifecycle
SET subscription_started_at=assignment.assigned_at,
    subscription_expires_at=assignment.assigned_at + interval '12 months',
    updated_at=clock_timestamp()
FROM public.customer_plan_assignments assignment
WHERE assignment.user_id=lifecycle.customer_id
  AND lifecycle.subscription_state='active'
  AND lifecycle.subscription_started_at IS NULL
  AND assignment.plan_key IN ('free','basic');

-- Renewals are represented in the existing request/payment workflow. Only renewal requests may keep the same plan.
ALTER TABLE public.customer_plan_change_requests
  ADD COLUMN request_type text NOT NULL DEFAULT 'plan_change'
  CHECK (request_type IN ('plan_change','renewal'));
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='public.customer_plan_change_requests'::regclass
      AND contype='c' AND pg_get_constraintdef(oid) LIKE '%current_plan_key <> requested_plan_key%'
  LOOP
    EXECUTE format('ALTER TABLE public.customer_plan_change_requests DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END;
$$;
ALTER TABLE public.customer_plan_change_requests
  ADD CONSTRAINT customer_plan_change_request_type_plan_check
  CHECK ((request_type='plan_change' AND current_plan_key<>requested_plan_key)
      OR (request_type='renewal' AND current_plan_key=requested_plan_key
          AND requested_plan_key IN ('free','basic')));

CREATE TABLE public.customer_subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('activated','renewed','expired','business_plus_activated','business_plus_deactivated','business_plus_reactivated')),
  started_at timestamptz,
  expires_at timestamptz,
  actor_admin_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  payment_request_id uuid UNIQUE REFERENCES public.customer_payment_requests(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  cash_payment_id uuid UNIQUE REFERENCES public.admin_cash_payments(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_change_request_id uuid REFERENCES public.customer_plan_change_requests(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  reason text CHECK (reason IS NULL OR length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_subscription_events_customer_recent
  ON public.customer_subscription_events(customer_id, occurred_at DESC, id DESC);
CREATE FUNCTION public.reject_customer_subscription_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer subscription history is immutable'; END;
$$;
CREATE TRIGGER customer_subscription_events_immutable
  BEFORE UPDATE OR DELETE ON public.customer_subscription_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_subscription_event_mutation();

ALTER TABLE public.customer_notifications DROP CONSTRAINT customer_notifications_notification_type_check;
ALTER TABLE public.customer_notifications ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN (
    'team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked',
    'team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed',
    'plan_request_decided','payment_approved','payment_rejected','website_published','publication_approved',
    'publication_rejected','trial_granted','trial_expired','account_activation','account_update',
    'subscription_activated','subscription_renewed','subscription_expired','business_plus_activated',
    'business_plus_deactivated','business_plus_reactivated'
  ));

-- Replace only the migration's inactive setup placeholders. Keep any valid administrator configuration intact.
UPDATE public.customer_plan_prices AS price
SET amount=CASE price.plan_key WHEN 'free' THEN 100 WHEN 'basic' THEN 300 WHEN 'premium' THEN 500 END,
    billing_period=CASE WHEN price.plan_key='premium' THEN 'manual' ELSE 'annual' END,
    is_active=true,
    updated_at=clock_timestamp()
WHERE price.billing_period='configure_period'
  AND NOT EXISTS (
    SELECT 1 FROM public.customer_plan_prices configured
    WHERE configured.plan_key=price.plan_key AND configured.currency='ETB'
      AND configured.is_active AND configured.billing_period<>'configure_period'
  );
UPDATE public.customer_plan_prices AS price
SET amount=CASE price.plan_key WHEN 'free' THEN 100 WHEN 'basic' THEN 300 WHEN 'premium' THEN 500 END,
    billing_period=CASE WHEN price.plan_key='premium' THEN 'manual' ELSE 'annual' END,
    is_active=false,
    updated_at=clock_timestamp()
WHERE price.billing_period='configure_period'
  AND EXISTS (
    SELECT 1 FROM public.customer_plan_prices configured
    WHERE configured.plan_key=price.plan_key AND configured.currency='ETB'
      AND configured.is_active AND configured.billing_period<>'configure_period'
  );
