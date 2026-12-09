-- Extend the existing persistent in-app notification stream for billing controls.
-- Notification inserts are made in the same transaction as their business event.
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
    'business_plus_activated','business_plus_deactivated','business_plus_reactivated'
  ));
