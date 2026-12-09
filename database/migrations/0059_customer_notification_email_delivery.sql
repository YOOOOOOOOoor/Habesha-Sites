-- Durable, post-commit email delivery for existing customer notification events.
-- Existing addresses are not presumed verified; no verification state is backfilled.
ALTER TABLE public.users ADD COLUMN email_verified_at timestamptz;

-- The timestamp prevents the first worker run from sending email for old in-app history.
CREATE TABLE public.customer_notification_email_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled_from timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO public.customer_notification_email_settings(singleton) VALUES (true);

CREATE TABLE public.customer_notification_email_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL UNIQUE REFERENCES public.customer_notifications(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  recipient_email text,
  status text NOT NULL CHECK (status IN ('pending','processing','accepted','failed','permanently_failed','suppressed')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz,
  lease_expires_at timestamptz,
  accepted_at timestamptz,
  provider_message_id text,
  last_error_code text,
  last_error_message text CHECK (last_error_message IS NULL OR char_length(last_error_message) <= 300),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((status='processing') = (lease_expires_at IS NOT NULL)),
  CHECK ((status='accepted') = (accepted_at IS NOT NULL)),
  CHECK (status<>'pending' OR next_attempt_at IS NOT NULL),
  CHECK (status NOT IN ('pending','processing') OR recipient_email IS NOT NULL),
  CHECK (status<>'suppressed' OR recipient_email IS NULL)
);

CREATE INDEX customer_notification_email_delivery_due_idx
  ON public.customer_notification_email_deliveries(next_attempt_at,created_at,id)
  WHERE status='pending';
CREATE INDEX customer_notification_email_delivery_lease_idx
  ON public.customer_notification_email_deliveries(lease_expires_at,created_at,id)
  WHERE status='processing';
