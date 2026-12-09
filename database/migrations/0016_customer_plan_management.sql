-- Customer plan-change intents and configurable price catalog. No subscription or payment state is created here.
CREATE TABLE public.customer_plan_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  billing_period text NOT NULL CHECK (billing_period ~ '^[a-z][a-z0-9_-]{1,31}$'),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid NOT NULL REFERENCES public.users(id),
  updated_by_user_id uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX customer_plan_prices_active_unique
  ON public.customer_plan_prices(plan_key, currency, billing_period) WHERE is_active;
CREATE INDEX customer_plan_prices_public_active ON public.customer_plan_prices(plan_key) WHERE is_active;

CREATE TABLE public.customer_plan_pricing_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES public.users(id),
  action_type text NOT NULL CHECK (action_type IN ('created','updated')),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  price_id uuid NOT NULL REFERENCES public.customer_plan_prices(id),
  previous_value jsonb,
  new_value jsonb NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_plan_pricing_audit_recent ON public.customer_plan_pricing_audit_events(occurred_at DESC, id DESC);

CREATE TABLE public.customer_plan_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id),
  current_plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  requested_plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','awaiting_payment','approved','rejected','cancelled','closed')),
  message text CHECK (message IS NULL OR length(message) <= 1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by_user_id uuid REFERENCES public.users(id),
  decided_at timestamptz,
  decision_reason text CHECK (decision_reason IS NULL OR length(decision_reason) BETWEEN 1 AND 500),
  cancelled_at timestamptz,
  closed_by_user_id uuid REFERENCES public.users(id),
  closed_at timestamptz,
  close_reason text CHECK (close_reason IS NULL OR length(close_reason) BETWEEN 1 AND 500),
  CHECK (current_plan_key <> requested_plan_key)
);
CREATE UNIQUE INDEX customer_plan_change_one_active_request
  ON public.customer_plan_change_requests(customer_id) WHERE status IN ('pending','awaiting_payment');
CREATE INDEX customer_plan_change_customer_recent ON public.customer_plan_change_requests(customer_id, created_at DESC);
CREATE INDEX customer_plan_change_admin_queue ON public.customer_plan_change_requests(status, created_at DESC);

CREATE TABLE public.customer_plan_assignment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id),
  previous_plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  new_plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  actor_admin_user_id uuid NOT NULL REFERENCES public.users(id),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  request_id uuid NOT NULL UNIQUE REFERENCES public.customer_plan_change_requests(id),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_plan_assignment_events_customer_recent ON public.customer_plan_assignment_events(customer_id, occurred_at DESC);

-- Audit rows are append-only; the app role cannot rewrite pricing history through ordinary API operations.
CREATE FUNCTION public.reject_customer_plan_pricing_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer plan pricing audit events are immutable'; END;
$$;
CREATE TRIGGER customer_plan_pricing_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_plan_pricing_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_pricing_audit_mutation();
