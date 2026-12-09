CREATE TABLE public.website_owner_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  invited_display_name text NOT NULL CHECK (length(btrim(invited_display_name)) BETWEEN 1 AND 120),
  email_normalized text NOT NULL CHECK (email_normalized=lower(btrim(email_normalized)) AND length(email_normalized) BETWEEN 3 AND 254),
  token_hash char(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','revoked')),
  created_by_admin_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  accepted_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  accepted_at timestamptz,
  expired_at timestamptz,
  revoked_by_admin_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at>created_at),
  CHECK (
    (status='pending' AND accepted_by_user_id IS NULL AND accepted_at IS NULL AND expired_at IS NULL AND revoked_by_admin_id IS NULL AND revoked_at IS NULL)
    OR (status='accepted' AND accepted_by_user_id IS NOT NULL AND accepted_at IS NOT NULL AND expired_at IS NULL AND revoked_by_admin_id IS NULL AND revoked_at IS NULL)
    OR (status='expired' AND accepted_by_user_id IS NULL AND accepted_at IS NULL AND expired_at IS NOT NULL AND revoked_by_admin_id IS NULL AND revoked_at IS NULL)
    OR (status='revoked' AND accepted_by_user_id IS NULL AND accepted_at IS NULL AND expired_at IS NULL AND revoked_by_admin_id IS NOT NULL AND revoked_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX website_owner_invitation_one_pending_per_website
  ON public.website_owner_invitations(website_id) WHERE status='pending';
CREATE INDEX website_owner_invitation_history_idx
  ON public.website_owner_invitations(website_id,created_at DESC,id DESC);
CREATE INDEX website_owner_invitation_expiry_idx
  ON public.website_owner_invitations(expires_at,id) WHERE status='pending';
