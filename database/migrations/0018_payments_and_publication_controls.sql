CREATE TABLE public.payment_accounts (
  method text PRIMARY KEY CHECK (method IN ('cbe', 'telebirr')),
  account_holder text NOT NULL CHECK (length(trim(account_holder)) BETWEEN 1 AND 160),
  account_number text CHECK (account_number IS NULL OR length(trim(account_number)) BETWEEN 1 AND 80),
  phone_number text CHECK (phone_number IS NULL OR length(trim(phone_number)) BETWEEN 1 AND 40),
  instructions text NOT NULL CHECK (length(trim(instructions)) BETWEEN 1 AND 2000),
  is_active boolean NOT NULL DEFAULT false,
  updated_by_user_id uuid NOT NULL REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (account_number IS NOT NULL OR phone_number IS NOT NULL)
);

CREATE TABLE public.payment_account_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  method text NOT NULL CHECK (method IN ('cbe', 'telebirr')),
  admin_user_id uuid NOT NULL REFERENCES public.users(id),
  previous_value jsonb,
  new_value jsonb NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payment_account_audit_recent ON public.payment_account_audit_events(occurred_at DESC, id DESC);

CREATE TABLE public.payment_receipts (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES public.users(id),
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png)$'),
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, customer_id)
);
CREATE INDEX payment_receipts_customer_recent ON public.payment_receipts(customer_id, created_at DESC);

CREATE TABLE public.customer_payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id),
  plan_change_request_id uuid NOT NULL REFERENCES public.customer_plan_change_requests(id),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key),
  price_id uuid NOT NULL,
  billing_period text NOT NULL CHECK (billing_period ~ '^[a-z][a-z0-9_-]{1,31}$'),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  method text NOT NULL CHECK (method IN ('cbe', 'telebirr')),
  transaction_reference text NOT NULL CHECK (length(trim(transaction_reference)) BETWEEN 4 AND 120),
  receipt_id uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_by_user_id uuid REFERENCES public.users(id),
  reviewed_at timestamptz,
  rejection_reason text CHECK (rejection_reason IS NULL OR length(trim(rejection_reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (price_id, plan_key) REFERENCES public.customer_plan_prices(id, plan_key),
  FOREIGN KEY (receipt_id, customer_id) REFERENCES public.payment_receipts(id, customer_id),
  CHECK ((status = 'pending' AND reviewed_by_user_id IS NULL AND reviewed_at IS NULL AND rejection_reason IS NULL)
      OR (status = 'approved' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NULL)
      OR (status = 'rejected' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NOT NULL))
);
CREATE UNIQUE INDEX customer_payment_reference_unique ON public.customer_payment_requests(method, lower(btrim(transaction_reference)));
CREATE UNIQUE INDEX customer_payment_one_pending_per_change ON public.customer_payment_requests(plan_change_request_id) WHERE status = 'pending';
CREATE INDEX customer_payment_customer_recent ON public.customer_payment_requests(customer_id, submitted_at DESC);
CREATE INDEX customer_payment_admin_queue ON public.customer_payment_requests(status, submitted_at DESC, id DESC);

CREATE TABLE public.payment_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_request_id uuid NOT NULL REFERENCES public.customer_payment_requests(id),
  admin_user_id uuid NOT NULL REFERENCES public.users(id),
  action text NOT NULL CHECK (action IN ('approved', 'rejected')),
  reason text CHECK (reason IS NULL OR length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payment_audit_request_recent ON public.payment_audit_events(payment_request_id, occurred_at DESC);

CREATE FUNCTION public.reject_payment_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'payment and platform setting audit events are immutable'; END;
$$;
CREATE TRIGGER payment_account_audit_immutable BEFORE UPDATE OR DELETE ON public.payment_account_audit_events FOR EACH ROW EXECUTE FUNCTION public.reject_payment_audit_mutation();
CREATE TRIGGER payment_audit_immutable BEFORE UPDATE OR DELETE ON public.payment_audit_events FOR EACH ROW EXECUTE FUNCTION public.reject_payment_audit_mutation();

CREATE TABLE public.platform_settings (
  setting_key text PRIMARY KEY CHECK (setting_key = 'publication_approval_required'),
  setting_value boolean NOT NULL DEFAULT false,
  updated_by_user_id uuid REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO public.platform_settings(setting_key, setting_value) VALUES ('publication_approval_required', false);
CREATE TABLE public.platform_setting_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key text NOT NULL REFERENCES public.platform_settings(setting_key),
  admin_user_id uuid NOT NULL REFERENCES public.users(id),
  previous_value boolean NOT NULL,
  new_value boolean NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX platform_setting_audit_recent ON public.platform_setting_audit_events(occurred_at DESC, id DESC);
CREATE TRIGGER platform_setting_audit_immutable BEFORE UPDATE OR DELETE ON public.platform_setting_audit_events FOR EACH ROW EXECUTE FUNCTION public.reject_payment_audit_mutation();
