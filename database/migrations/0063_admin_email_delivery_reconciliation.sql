-- Preserve the original notification delivery while allowing explicit, linked resends.
ALTER TABLE public.customer_notification_email_deliveries
  DROP CONSTRAINT customer_notification_email_deliveries_notification_id_key,
  ADD COLUMN resend_of_delivery_id uuid,
  ADD CONSTRAINT customer_notification_email_deliveries_id_notification_unique
    UNIQUE (id, notification_id),
  ADD CONSTRAINT customer_notification_email_deliveries_resend_same_notification_fk
    FOREIGN KEY (resend_of_delivery_id, notification_id)
    REFERENCES public.customer_notification_email_deliveries(id, notification_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_notification_email_deliveries_resend_not_self_check
    CHECK (resend_of_delivery_id IS NULL OR resend_of_delivery_id <> id);

CREATE UNIQUE INDEX customer_notification_email_original_delivery_unique_idx
  ON public.customer_notification_email_deliveries(notification_id)
  WHERE resend_of_delivery_id IS NULL;

CREATE UNIQUE INDEX customer_notification_email_active_resend_unique_idx
  ON public.customer_notification_email_deliveries(resend_of_delivery_id)
  WHERE resend_of_delivery_id IS NOT NULL AND status IN ('pending','processing');

CREATE INDEX customer_notification_email_resend_history_idx
  ON public.customer_notification_email_deliveries(resend_of_delivery_id, created_at DESC, id DESC)
  WHERE resend_of_delivery_id IS NOT NULL;

CREATE TABLE public.customer_notification_email_reconciliation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL REFERENCES public.customer_notification_email_deliveries(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  resend_delivery_id uuid REFERENCES public.customer_notification_email_deliveries(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('confirmed_accepted','confirmed_not_accepted','left_uncertain','resend_requested')),
  previous_status text NOT NULL CHECK (previous_status='uncertain'),
  resulting_status text NOT NULL CHECK (resulting_status IN ('accepted','failed','uncertain')),
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 1 AND 500),
  evidence_reference text CHECK (evidence_reference IS NULL OR char_length(trim(evidence_reference)) BETWEEN 1 AND 200),
  duplicate_risk_acknowledged boolean NOT NULL DEFAULT false,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    (action='confirmed_accepted' AND resulting_status='accepted' AND evidence_reference IS NOT NULL AND resend_delivery_id IS NULL AND NOT duplicate_risk_acknowledged)
    OR (action='confirmed_not_accepted' AND resulting_status='failed' AND evidence_reference IS NOT NULL AND resend_delivery_id IS NULL AND NOT duplicate_risk_acknowledged)
    OR (action='left_uncertain' AND resulting_status='uncertain' AND evidence_reference IS NULL AND resend_delivery_id IS NULL AND NOT duplicate_risk_acknowledged)
    OR (action='resend_requested' AND resulting_status='uncertain' AND evidence_reference IS NULL AND resend_delivery_id IS NOT NULL AND duplicate_risk_acknowledged)
  )
);

CREATE INDEX customer_notification_email_reconciliation_history_idx
  ON public.customer_notification_email_reconciliation_actions(delivery_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.reject_customer_notification_email_reconciliation_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'customer notification email reconciliation history is immutable' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER customer_notification_email_reconciliation_immutable
  BEFORE UPDATE OR DELETE ON public.customer_notification_email_reconciliation_actions
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_notification_email_reconciliation_mutation();

GRANT SELECT ON public.customer_notification_email_reconciliation_actions TO habesha_sites_app;
GRANT INSERT (delivery_id, resend_delivery_id, admin_user_id, action, previous_status, resulting_status, reason, evidence_reference, duplicate_risk_acknowledged)
  ON public.customer_notification_email_reconciliation_actions TO habesha_sites_app;
