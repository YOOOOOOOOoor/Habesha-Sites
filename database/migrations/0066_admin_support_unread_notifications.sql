-- Allow customer messages to notify administrators without broadening other notification targets.
ALTER TABLE public.customer_notifications
  DROP CONSTRAINT customer_notifications_notification_type_check,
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
      'subscription_billing_period_changed','subscription_expiring_7_days','subscription_expiring_1_day',
      'support_customer_message'
    ));

ALTER TABLE public.customer_notifications
  DROP CONSTRAINT customer_notifications_target_path_check,
  ADD CONSTRAINT customer_notifications_target_path_check
    CHECK (
      target_path IS NULL
      OR target_path LIKE '/customer/%'
      OR (
        notification_type = 'support_customer_message'
        AND target_path ~ '^/admin/support/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      )
    );

-- A new customer message opens a fresh unread notification after the previous one is read.
CREATE UNIQUE INDEX customer_notifications_unread_admin_support_conversation_idx
  ON public.customer_notifications(user_id, target_path)
  WHERE notification_type = 'support_customer_message' AND read_at IS NULL;
