-- Part 2 prerequisites: apply 0024_customer_lifecycle_trials.sql first.
ALTER TABLE public.customer_lifecycles
  ADD COLUMN activation_state text NOT NULL DEFAULT 'not_required'
    CHECK (activation_state IN ('not_required','invited','activated')),
  ADD COLUMN editing_access_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.admin_cash_payments ADD COLUMN reference text;
ALTER TABLE public.customer_notifications DROP CONSTRAINT customer_notifications_notification_type_check;
ALTER TABLE public.customer_notifications ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN ('team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked','team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed','plan_request_decided','payment_approved','payment_rejected','website_published','publication_approved','publication_rejected','trial_granted','trial_expired','account_update','account_activation'));

CREATE TABLE public.customer_activation_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_by_admin_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_activation_tokens_customer_idx ON public.customer_activation_tokens(customer_id,created_at DESC);

CREATE TABLE public.customer_activation_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES public.users(id),
  admin_user_id uuid REFERENCES public.users(id), action text NOT NULL CHECK(action IN ('invited','replaced','activated','expired')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.customer_editing_access_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES public.users(id),
  admin_user_id uuid NOT NULL REFERENCES public.users(id), previous_state boolean NOT NULL, new_state boolean NOT NULL,
  reason text, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
