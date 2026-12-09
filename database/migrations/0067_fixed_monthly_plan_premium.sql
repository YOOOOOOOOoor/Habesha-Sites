-- Fixed-premium monthly pricing is explicit metadata on current catalog rows
-- and immutable price versions. Existing rows stay NULL and are not repriced.
ALTER TABLE public.customer_plan_prices
  ADD COLUMN monthly_premium numeric(12,2)
    CHECK (monthly_premium IS NULL OR monthly_premium >= 0);

ALTER TABLE public.customer_plan_price_versions
  ADD COLUMN monthly_premium numeric(12,2)
    CHECK (monthly_premium IS NULL OR monthly_premium >= 0);
