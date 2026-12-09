CREATE TABLE public.customer_lifecycles (
  customer_id uuid PRIMARY KEY REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  acquisition_type text NOT NULL DEFAULT 'self_service' CHECK (acquisition_type IN ('self_service','admin_created')),
  subscription_state text NOT NULL DEFAULT 'awaiting_payment' CHECK (subscription_state IN ('awaiting_payment','active','expired','cancelled')),
  trial_state text NOT NULL DEFAULT 'none' CHECK (trial_state IN ('none','active','expired')),
  trial_started_at timestamptz,
  trial_expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CHECK ((trial_state='none' AND trial_started_at IS NULL AND trial_expires_at IS NULL)
      OR (trial_state IN ('active','expired') AND trial_started_at IS NOT NULL AND trial_expires_at=trial_started_at + interval '24 hours'))
);

-- Existing customer assignments predate lifecycle billing; keep their access intact.
INSERT INTO public.customer_lifecycles(customer_id,acquisition_type,subscription_state)
SELECT id,'self_service','active' FROM public.users WHERE platform_role='client'
ON CONFLICT(customer_id) DO NOTHING;

CREATE FUNCTION public.initialize_customer_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.platform_role='client' THEN
    INSERT INTO public.customer_lifecycles(customer_id,acquisition_type,subscription_state)
    VALUES(NEW.id,'self_service','awaiting_payment') ON CONFLICT(customer_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_initialize_customer_lifecycle AFTER INSERT ON public.users
FOR EACH ROW EXECUTE FUNCTION public.initialize_customer_lifecycle();

CREATE TABLE public.customer_trial_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  admin_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action text NOT NULL CHECK(action IN ('granted','regranted','expired')),
  trial_started_at timestamptz NOT NULL,
  trial_expires_at timestamptz NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CHECK(trial_expires_at=trial_started_at + interval '24 hours')
);
CREATE INDEX customer_trial_audit_customer_recent ON public.customer_trial_audit_events(customer_id,occurred_at DESC);
CREATE FUNCTION public.prevent_customer_trial_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer trial audit history is immutable'; END;
$$;
CREATE TRIGGER customer_trial_audit_immutable BEFORE UPDATE OR DELETE ON public.customer_trial_audit_events
FOR EACH ROW EXECUTE FUNCTION public.prevent_customer_trial_audit_mutation();

CREATE INDEX customer_lifecycles_trial_expiry_idx ON public.customer_lifecycles(trial_expires_at)
WHERE trial_state='active';

ALTER TABLE public.customer_notifications DROP CONSTRAINT customer_notifications_notification_type_check;
ALTER TABLE public.customer_notifications ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN ('team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked','team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed','plan_request_decided','payment_approved','payment_rejected','website_published','publication_approved','publication_rejected','trial_granted','trial_expired'));

ALTER TABLE public.websites ADD COLUMN lifecycle_suspended boolean NOT NULL DEFAULT false;
ALTER TABLE public.websites ADD CONSTRAINT websites_lifecycle_suspension_check
  CHECK (lifecycle_suspended=false OR status='suspended');

ALTER TABLE public.customer_plan_change_requests
  ADD CONSTRAINT customer_plan_change_customer_plan_unique UNIQUE(id,customer_id,requested_plan_key);

CREATE TABLE public.admin_cash_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_change_request_id uuid NOT NULL UNIQUE,
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  price_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL CHECK(amount>0),
  currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
  accepted_by_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  paid_at timestamptz NOT NULL,
  note text CHECK(note IS NULL OR length(note)<=1000),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT admin_cash_payment_request_match_fk FOREIGN KEY(plan_change_request_id,customer_id,plan_key)
    REFERENCES public.customer_plan_change_requests(id,customer_id,requested_plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT admin_cash_payment_price_match_fk FOREIGN KEY(price_id,plan_key)
    REFERENCES public.customer_plan_prices(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX admin_cash_payments_customer_recent ON public.admin_cash_payments(customer_id,paid_at DESC);
CREATE TABLE public.admin_cash_payment_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.admin_cash_payments(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action text NOT NULL CHECK(action='recorded'),
  occurred_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  reason text
);
CREATE FUNCTION public.prevent_admin_cash_payment_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'admin cash payment history is immutable'; END;
$$;
CREATE TRIGGER admin_cash_payment_immutable BEFORE UPDATE OR DELETE ON public.admin_cash_payments
FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_cash_payment_history_mutation();
CREATE TRIGGER admin_cash_payment_audit_immutable BEFORE UPDATE OR DELETE ON public.admin_cash_payment_audit_events
FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_cash_payment_history_mutation();
