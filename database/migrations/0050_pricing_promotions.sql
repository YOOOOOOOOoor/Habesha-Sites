-- Batch 1 pricing metadata and scheduled percentage promotions.
-- Existing active annual prices remain manual so this migration does not
-- reinterpret any configured amount or historical price snapshot.
ALTER TABLE public.customer_plan_prices
  ADD COLUMN yearly_price_mode text NOT NULL DEFAULT 'manual'
    CHECK (yearly_price_mode IN ('automatic','manual'));

ALTER TABLE public.customer_payment_requests
  ADD COLUMN pricing_snapshot jsonb,
  ADD CONSTRAINT customer_payment_pricing_snapshot_object
    CHECK (pricing_snapshot IS NULL OR jsonb_typeof(pricing_snapshot)='object');

CREATE TABLE public.customer_plan_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  billing_period text NOT NULL CHECK (billing_period IN ('monthly','annual','both')),
  percentage numeric(5,2) NOT NULL CHECK (percentage > 0 AND percentage <= 100),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deactivated_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  deactivated_at timestamptz,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  CHECK (ends_at > starts_at),
  CHECK ((is_active AND deactivated_at IS NULL AND deactivated_by_user_id IS NULL)
      OR (NOT is_active AND deactivated_at IS NOT NULL AND deactivated_by_user_id IS NOT NULL))
);
CREATE INDEX customer_plan_promotions_lookup
  ON public.customer_plan_promotions(plan_key, starts_at, ends_at) WHERE is_active;

CREATE TABLE public.customer_plan_promotion_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promotion_id uuid NOT NULL REFERENCES public.customer_plan_promotions(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('created','updated','deactivated')),
  previous_value jsonb,
  new_value jsonb NOT NULL CHECK (jsonb_typeof(new_value)='object'),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_plan_promotion_audit_recent
  ON public.customer_plan_promotion_audit_events(occurred_at DESC, id DESC);

CREATE FUNCTION public.reject_customer_plan_promotion_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer plan promotion audit events are immutable'; END;
$$;
CREATE TRIGGER customer_plan_promotion_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_plan_promotion_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_promotion_audit_mutation();

CREATE FUNCTION public.reject_payment_pricing_snapshot_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.pricing_snapshot IS DISTINCT FROM NEW.pricing_snapshot THEN
    RAISE EXCEPTION 'payment pricing snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER customer_payment_pricing_snapshot_immutable
  BEFORE UPDATE ON public.customer_payment_requests
  FOR EACH ROW EXECUTE FUNCTION public.reject_payment_pricing_snapshot_mutation();

-- Keep the API role's new access column-scoped; do not grant table-wide rights.
GRANT SELECT (id, name, plan_key, billing_period, percentage, starts_at, ends_at, is_active, created_by_user_id, created_at, deactivated_by_user_id, deactivated_at, reason)
  ON TABLE public.customer_plan_promotions TO habesha_sites_app;
GRANT INSERT (name, plan_key, billing_period, percentage, starts_at, ends_at, created_by_user_id, reason),
      UPDATE (name, plan_key, billing_period, percentage, starts_at, ends_at, is_active, deactivated_by_user_id, deactivated_at, reason)
  ON TABLE public.customer_plan_promotions TO habesha_sites_app;
GRANT SELECT (id, promotion_id, action, reason, occurred_at)
  ON TABLE public.customer_plan_promotion_audit_events TO habesha_sites_app;
GRANT INSERT (promotion_id, admin_user_id, action, previous_value, new_value, reason)
  ON TABLE public.customer_plan_promotion_audit_events TO habesha_sites_app;
GRANT SELECT (pricing_snapshot), INSERT (pricing_snapshot)
  ON TABLE public.customer_payment_requests TO habesha_sites_app;
