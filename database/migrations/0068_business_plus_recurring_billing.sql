-- Enable recurring monthly and annual billing for Business Plus while retaining
-- immutable legacy manual price versions and their historical references.
DO $migration$
DECLARE
  price_terms_definition text;
  normalized_price_terms text;
  renewal_request_definition text;
BEGIN
  SELECT pg_get_constraintdef(oid)
    INTO price_terms_definition
  FROM pg_constraint
  WHERE conrelid='public.customer_plan_price_versions'::regclass
    AND conname='customer_plan_price_versions_purchasable_terms_check'
    AND contype='c';

  -- pg_get_constraintdef may vary whitespace, parentheses and literal casts
  -- across PostgreSQL versions. Normalize those presentation details, then
  -- check the 0051 semantics in both of PostgreSQL's IN/ANY renderings.
  normalized_price_terms := lower(regexp_replace(price_terms_definition, '[[:space:]()]', '', 'g'));
  normalized_price_terms := replace(normalized_price_terms, '::text', '');
  normalized_price_terms := replace(normalized_price_terms, '::numeric', '');

  IF price_terms_definition IS NULL
     OR position('notpurchasableor' IN normalized_price_terms)=0
     OR position('amount>0and' IN normalized_price_terms)=0
     OR NOT (
       position('plan_keyin(''free'',''basic'')' IN normalized_price_terms)>0
       OR position('plan_key=anyarray[''free'',''basic'']' IN normalized_price_terms)>0
     )
     OR NOT (
       position('billing_periodin(''monthly'',''annual'')' IN normalized_price_terms)>0
       OR position('billing_period=anyarray[''monthly'',''annual'']' IN normalized_price_terms)>0
     )
     OR position('plan_key=''premium''' IN normalized_price_terms)=0
     OR position('billing_period=''manual''' IN normalized_price_terms)=0 THEN
    RAISE EXCEPTION 'Unexpected or missing customer_plan_price_versions_purchasable_terms_check definition';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.customer_plan_price_versions
    WHERE purchasable AND plan_key='premium' AND billing_period='manual'
      AND provenance IS DISTINCT FROM 'cutover_catalog'
  ) THEN
    RAISE EXCEPTION 'Found purchasable premium/manual price versions outside the immutable cutover catalog';
  END IF;

  SELECT pg_get_constraintdef(oid)
    INTO renewal_request_definition
  FROM pg_constraint
  WHERE conrelid='public.customer_plan_change_requests'::regclass
    AND conname='customer_plan_change_request_type_plan_check'
    AND contype='c';

  IF renewal_request_definition IS NULL
     OR renewal_request_definition NOT ILIKE '%request_type = ''plan_change''%'
     OR renewal_request_definition NOT ILIKE '%request_type = ''renewal''%'
     OR renewal_request_definition NOT ILIKE '%requested_plan_key%free%basic%'
     OR renewal_request_definition ILIKE '%requested_plan_key%premium%' THEN
    RAISE EXCEPTION 'Unexpected or missing customer_plan_change_request_type_plan_check definition';
  END IF;
END
$migration$;

ALTER TABLE public.customer_plan_price_versions
  DROP CONSTRAINT customer_plan_price_versions_purchasable_terms_check;

ALTER TABLE public.customer_plan_price_versions
  ADD CONSTRAINT customer_plan_price_versions_purchasable_terms_check
  CHECK (
    NOT purchasable
    OR (
      amount > 0
      AND plan_key IN ('free','basic','premium')
      AND billing_period IN ('monthly','annual')
    )
    OR (
      -- 0044's cutover catalog version is immutable and may already be marked
      -- purchasable. Retain that historical snapshot, but never allow a new
      -- admin_update manual price version to satisfy this exception.
      amount > 0 AND plan_key='premium' AND billing_period='manual'
      AND provenance='cutover_catalog'
    )
  );

-- The CHECK above must grandfather immutable cutover rows already present in
-- the table. This INSERT trigger prevents that provenance label from being
-- used to create any new purchasable Premium/manual version.
CREATE FUNCTION public.reject_new_premium_manual_price_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.purchasable AND NEW.plan_key='premium' AND NEW.billing_period='manual' THEN
    RAISE EXCEPTION 'new purchasable premium/manual price versions are not supported';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER customer_plan_price_versions_no_new_premium_manual
  BEFORE INSERT ON public.customer_plan_price_versions
  FOR EACH ROW EXECUTE FUNCTION public.reject_new_premium_manual_price_version();

ALTER TABLE public.customer_plan_change_requests
  DROP CONSTRAINT customer_plan_change_request_type_plan_check;

ALTER TABLE public.customer_plan_change_requests
  ADD CONSTRAINT customer_plan_change_request_type_plan_check
  CHECK (
    (request_type='plan_change' AND current_plan_key<>requested_plan_key)
    OR (request_type='renewal' AND current_plan_key=requested_plan_key
        AND requested_plan_key IN ('free','basic','premium'))
  );

-- Retire the mutable catalog offers. Do not update immutable price versions or
-- delete catalog/payment/history rows that may be referenced by foreign keys.
UPDATE public.customer_plan_prices
SET is_active=false, updated_at=clock_timestamp()
WHERE plan_key='premium' AND billing_period='manual' AND is_active;
