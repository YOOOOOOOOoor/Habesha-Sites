-- Stable domain identities make notification inserts idempotent without merging unrelated events.
ALTER TABLE public.customer_notifications
  ADD COLUMN source_event_type text,
  ADD COLUMN source_event_id uuid,
  ADD CONSTRAINT customer_notifications_source_event_pair_check
    CHECK ((source_event_type IS NULL) = (source_event_id IS NULL)),
  ADD CONSTRAINT customer_notifications_source_event_type_check
    CHECK (source_event_type IS NULL OR (char_length(source_event_type) BETWEEN 1 AND 100));

CREATE UNIQUE INDEX customer_notifications_source_event_unique_idx
  ON public.customer_notifications(user_id,source_event_type,source_event_id)
  WHERE source_event_id IS NOT NULL;

-- SMTP has no idempotency key. Preserve the state before each attempt can reach SMTP,
-- and quarantine expired sends whose acceptance result may be unknowable.
ALTER TABLE public.customer_notification_email_deliveries
  DROP CONSTRAINT customer_notification_email_deliveries_status_check;

ALTER TABLE public.customer_notification_email_deliveries
  ADD CONSTRAINT customer_notification_email_deliveries_status_check
    CHECK (status IN ('pending','processing','accepted','failed','permanently_failed','suppressed','uncertain'));

CREATE TABLE public.customer_notification_email_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL REFERENCES public.customer_notification_email_deliveries(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  status text NOT NULL CHECK (status IN ('claimed','sending','accepted','retryable_failure','permanent_failure','uncertain','abandoned')),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  send_started_at timestamptz,
  finished_at timestamptz,
  provider_message_id text,
  error_code text,
  error_message text CHECK (error_message IS NULL OR char_length(error_message) <= 300),
  UNIQUE(delivery_id,attempt_number),
  CHECK ((status='claimed' AND send_started_at IS NULL AND finished_at IS NULL)
      OR (status='sending' AND send_started_at IS NOT NULL AND finished_at IS NULL)
      OR (status IN ('accepted','retryable_failure','permanent_failure','uncertain','abandoned') AND finished_at IS NOT NULL))
);

CREATE UNIQUE INDEX customer_notification_email_attempt_active_unique_idx
  ON public.customer_notification_email_delivery_attempts(delivery_id)
  WHERE status IN ('claimed','sending');

CREATE INDEX customer_notification_email_attempt_history_idx
  ON public.customer_notification_email_delivery_attempts(delivery_id,attempt_number DESC);
