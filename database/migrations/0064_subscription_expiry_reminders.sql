-- One reminder of each interval for each persisted subscription expiry.
-- A renewal with a changed expiry creates a separate eligible pair.
CREATE TABLE public.customer_subscription_expiry_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customer_lifecycles(customer_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  subscription_expires_at timestamptz NOT NULL,
  reminder_days smallint NOT NULL CHECK (reminder_days IN (1,7)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(customer_id,subscription_expires_at,reminder_days)
);

CREATE FUNCTION public.reject_customer_subscription_expiry_reminder_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'customer subscription expiry reminder history is immutable' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER customer_subscription_expiry_reminders_immutable
  BEFORE UPDATE OR DELETE ON public.customer_subscription_expiry_reminders
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_subscription_expiry_reminder_mutation();

ALTER TABLE public.customer_notifications
  DROP CONSTRAINT customer_notifications_notification_type_check;

ALTER TABLE public.customer_notifications
  ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN (
    'team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked',
    'team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed',
    'plan_request_decided','plan_payment_needed','payment_approved','payment_rejected','payment_submitted',
    'website_published','publication_approved','publication_rejected','trial_granted','trial_expired',
    'account_activation','account_update','subscription_activated','subscription_renewed','subscription_expired',
    'subscription_grace_started','subscription_cancellation_scheduled','subscription_reactivated',
    'subscription_downgrade_scheduled','subscription_downgrade_cancelled','subscription_downgrade_applied',
    'business_plus_activated','business_plus_deactivated','business_plus_reactivated',
    'subscription_billing_period_changed','subscription_expiring_7_days','subscription_expiring_1_day'
  ));
