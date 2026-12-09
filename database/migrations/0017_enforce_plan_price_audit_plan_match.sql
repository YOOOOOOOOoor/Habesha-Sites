-- Keep each pricing audit event tied to a price from the same recorded plan.
-- This is forward-only because 0016 may already be present outside this checkout.
ALTER TABLE public.customer_plan_prices
  ADD CONSTRAINT customer_plan_prices_id_plan_key_unique UNIQUE (id, plan_key);

ALTER TABLE public.customer_plan_pricing_audit_events
  ADD CONSTRAINT customer_plan_pricing_audit_price_plan_fk
  FOREIGN KEY (price_id, plan_key)
  REFERENCES public.customer_plan_prices (id, plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
