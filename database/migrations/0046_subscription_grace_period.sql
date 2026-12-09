-- Paid subscription expiry has an explicit seven-day grace state. Existing
-- timestamps and immutable period history are intentionally left unchanged.
ALTER TABLE public.customer_lifecycles
  DROP CONSTRAINT customer_lifecycles_subscription_state_check;
ALTER TABLE public.customer_lifecycles
  ADD CONSTRAINT customer_lifecycles_subscription_state_check
  CHECK (subscription_state IN ('awaiting_payment','active','grace','expired','cancelled','manually_deactivated'));

ALTER TABLE public.customer_subscriptions
  DROP CONSTRAINT customer_subscriptions_status_check;
ALTER TABLE public.customer_subscriptions
  ADD CONSTRAINT customer_subscriptions_status_check
  CHECK (status IN ('awaiting_payment','active','grace','expired','cancelled','manually_deactivated'));

ALTER TABLE public.customer_subscription_events
  DROP CONSTRAINT customer_subscription_events_event_type_check;
ALTER TABLE public.customer_subscription_events
  ADD CONSTRAINT customer_subscription_events_event_type_check
  CHECK (event_type IN ('activated','renewed','grace_started','expired','business_plus_activated','business_plus_deactivated','business_plus_reactivated'));

ALTER TABLE public.customer_notifications
  DROP CONSTRAINT customer_notifications_notification_type_check;
ALTER TABLE public.customer_notifications
  ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN (
    'team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked',
    'team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed',
    'plan_request_decided','plan_payment_needed','payment_approved','payment_rejected','website_published','publication_approved',
    'publication_rejected','trial_granted','trial_expired','account_activation','account_update',
    'subscription_activated','subscription_renewed','subscription_expired','subscription_grace_started',
    'business_plus_activated','business_plus_deactivated','business_plus_reactivated'
  ));

DROP INDEX IF EXISTS public.customer_lifecycles_subscription_expiry_idx;
CREATE INDEX customer_lifecycles_subscription_expiry_idx
  ON public.customer_lifecycles(subscription_expires_at)
  WHERE subscription_state IN ('active','grace') AND subscription_expires_at IS NOT NULL;
