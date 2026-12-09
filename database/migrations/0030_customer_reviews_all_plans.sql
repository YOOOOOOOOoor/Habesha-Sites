-- TEMPORARY TESTING AVAILABILITY: Customer Reviews is enabled for each of the
-- three active/public subscription plans (Free, Basic, Premium).
-- The customer_plan_entitlements rows remain the runtime source of truth, so a
-- future Business Plus-only policy can be configured centrally by changing the
-- customer_reviews values for free/basic in the admin Plan Features interface,
-- or in a later forward migration. Do not add plan-name checks to application code.
UPDATE public.customer_plan_entitlements
SET value = 'true'::jsonb
WHERE feature_key = 'customer_reviews'
  AND plan_key IN ('free', 'basic', 'premium');
