CREATE TABLE public.customer_plan_availability_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES public.users(id),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  previous_is_active boolean NOT NULL,
  is_active boolean NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX customer_plan_availability_audit_recent
  ON public.customer_plan_availability_audit_events(occurred_at DESC, id DESC);

CREATE FUNCTION public.reject_customer_plan_availability_audit_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'customer plan availability audit events are immutable' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER customer_plan_availability_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_plan_availability_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_availability_audit_mutation();
