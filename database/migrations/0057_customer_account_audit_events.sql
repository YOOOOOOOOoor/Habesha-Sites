CREATE TABLE public.customer_account_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('suspended', 'restored')),
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 1 AND 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX customer_account_audit_customer_history_idx
  ON public.customer_account_audit_events(customer_id, occurred_at DESC, id DESC);
CREATE INDEX customer_account_audit_actor_history_idx
  ON public.customer_account_audit_events(actor_user_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.reject_customer_account_audit_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'customer account audit events are immutable' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER customer_account_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_account_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_account_audit_mutation();

GRANT SELECT ON public.customer_account_audit_events TO habesha_sites_app;
GRANT INSERT (customer_id, actor_user_id, event_type, reason, metadata)
  ON public.customer_account_audit_events TO habesha_sites_app;
