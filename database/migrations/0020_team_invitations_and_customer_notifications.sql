CREATE TABLE public.website_team_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  email_normalized text NOT NULL CHECK (email_normalized = lower(btrim(email_normalized)) AND length(email_normalized) BETWEEN 3 AND 254),
  invited_role text NOT NULL CHECK (invited_role IN ('editor','viewer')),
  token_hash char(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','revoked')),
  created_by_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  invited_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  accepted_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  accepted_at timestamptz,
  expired_at timestamptz,
  revoked_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at),
  CHECK (
    (status='pending' AND accepted_by_user_id IS NULL AND accepted_at IS NULL AND expired_at IS NULL AND revoked_by_user_id IS NULL AND revoked_at IS NULL)
    OR (status='accepted' AND accepted_by_user_id IS NOT NULL AND accepted_at IS NOT NULL AND expired_at IS NULL AND revoked_by_user_id IS NULL AND revoked_at IS NULL)
    OR (status='expired' AND accepted_by_user_id IS NULL AND accepted_at IS NULL AND expired_at IS NOT NULL AND revoked_by_user_id IS NULL AND revoked_at IS NULL)
    OR (status='revoked' AND accepted_by_user_id IS NULL AND accepted_at IS NULL AND expired_at IS NULL AND revoked_by_user_id IS NOT NULL AND revoked_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX website_team_invitation_one_pending_email
  ON public.website_team_invitations(website_id,email_normalized) WHERE status='pending';
CREATE INDEX website_team_invitation_list_idx
  ON public.website_team_invitations(website_id,created_at DESC,id DESC);
CREATE INDEX website_team_invitation_expiry_idx
  ON public.website_team_invitations(expires_at,id) WHERE status='pending';

CREATE TABLE public.customer_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  notification_type text NOT NULL CHECK (notification_type IN ('team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked','team_member_role_changed','team_member_removed')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  message text NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 500),
  target_path text CHECK (target_path IS NULL OR target_path LIKE '/customer/%'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at timestamptz
);
CREATE INDEX customer_notifications_user_list_idx
  ON public.customer_notifications(user_id,created_at DESC,id DESC);
CREATE INDEX customer_notifications_user_unread_idx
  ON public.customer_notifications(user_id,created_at DESC,id DESC) WHERE read_at IS NULL;

CREATE TABLE public.website_team_operation_limits (
  source_hash char(64) NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  operation text NOT NULL CHECK (operation IN ('invitation_create','invitation_accept')),
  window_started_at timestamptz NOT NULL,
  attempt_count integer NOT NULL CHECK (attempt_count > 0),
  PRIMARY KEY (source_hash,operation)
);
CREATE INDEX website_team_operation_limits_window_idx
  ON public.website_team_operation_limits(window_started_at);
