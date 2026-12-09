-- Allow immutable price snapshots for every recurring term supported by the
-- pricing service. Migration 0044's original check only allowed annual Free
-- and Basic prices, which made newly configured monthly prices fail to save.
DO $migration$
DECLARE
  target_constraint text;
  matching_constraints text[];
BEGIN
  SELECT array_agg(constraint_row.conname)
    INTO matching_constraints
  FROM pg_constraint constraint_row
  WHERE constraint_row.conrelid = 'public.customer_plan_price_versions'::regclass
    AND constraint_row.contype = 'c'
    AND pg_get_constraintdef(constraint_row.oid) ILIKE '%purchasable%'
    AND pg_get_constraintdef(constraint_row.oid) ILIKE '%billing_period%';

  IF coalesce(cardinality(matching_constraints), 0) <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one purchasable billing-period constraint on public.customer_plan_price_versions';
  END IF;

  target_constraint := matching_constraints[1];
  EXECUTE format('ALTER TABLE public.customer_plan_price_versions DROP CONSTRAINT %I', target_constraint);
END
$migration$;

ALTER TABLE public.customer_plan_price_versions
  ADD CONSTRAINT customer_plan_price_versions_purchasable_terms_check
  CHECK (
    NOT purchasable
    OR (
      amount > 0
      AND (
        (plan_key IN ('free', 'basic') AND billing_period IN ('monthly', 'annual'))
        OR (plan_key = 'premium' AND billing_period = 'manual')
      )
    )
  );
