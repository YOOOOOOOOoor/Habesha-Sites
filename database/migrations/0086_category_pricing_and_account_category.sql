-- Category pricing and one website category per account.
-- Additive only: existing plan prices, payments, subscriptions and websites are not rewritten.
-- Category prices are seeded empty (NULL), so every price keeps falling back to today's
-- plan price until an administrator sets a category price.

-- 1. Category prices: plan x account category x billing period.
CREATE TABLE public.customer_plan_category_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  category_key text NOT NULL CHECK (category_key IN ('restaurant','cafe-bakery','personal','e-commerce')),
  billing_period text NOT NULL CHECK (billing_period IN ('monthly','annual')),
  currency char(3) NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
  amount numeric(12,2) CHECK (amount IS NULL OR amount > 0),
  updated_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_plan_category_prices_unique UNIQUE (plan_key, category_key, billing_period, currency)
);
COMMENT ON TABLE public.customer_plan_category_prices IS 'Optional price per plan, account category and billing period. NULL amount means use the plan default price.';

INSERT INTO public.customer_plan_category_prices(plan_key, category_key, billing_period, amount)
SELECT plan.plan_key, category.key, period.key, NULL
FROM public.customer_plans plan
CROSS JOIN (VALUES ('restaurant'),('cafe-bakery'),('personal'),('e-commerce')) AS category(key)
CROSS JOIN (VALUES ('monthly'),('annual')) AS period(key)
WHERE plan.plan_key IN ('free','basic','premium')
ON CONFLICT ON CONSTRAINT customer_plan_category_prices_unique DO NOTHING;

CREATE TABLE public.customer_plan_category_price_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_price_id uuid NOT NULL REFERENCES public.customer_plan_category_prices(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  previous_amount numeric(12,2),
  new_amount numeric(12,2),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION public.reject_category_price_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'category price audit events are immutable';
END;
$$;
CREATE TRIGGER customer_plan_category_price_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_plan_category_price_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_category_price_audit_mutation();

-- 2. Checkout availability per billing period. Both default to available, so nothing changes.
ALTER TABLE public.customer_plans
  ADD COLUMN monthly_checkout_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN annual_checkout_enabled boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.customer_plans.monthly_checkout_enabled IS 'Customers can start a new monthly purchase of this plan. Renewals of existing monthly subscriptions are not blocked.';
COMMENT ON COLUMN public.customer_plans.annual_checkout_enabled IS 'Customers can start a new yearly purchase of this plan. Renewals of existing yearly subscriptions are not blocked.';

-- 3. One website category per account.
CREATE TABLE public.customer_account_categories (
  customer_id uuid PRIMARY KEY REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE CASCADE,
  category_key text CHECK (category_key IS NULL OR category_key IN ('restaurant','cafe-bakery','personal','e-commerce')),
  chosen_at timestamptz,
  category_changes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(category_changes) = 'array'),
  source text NOT NULL CHECK (source IN ('customer_confirmed','admin','migration')),
  needs_review boolean NOT NULL DEFAULT false,
  review_categories text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_account_category_chosen CHECK ((category_key IS NULL) = (chosen_at IS NULL)),
  CONSTRAINT customer_account_category_review CHECK (NOT needs_review OR category_key IS NULL),
  CONSTRAINT customer_account_category_present CHECK (needs_review OR category_key IS NOT NULL)
);
CREATE INDEX customer_account_categories_review_idx ON public.customer_account_categories(customer_id) WHERE needs_review;
COMMENT ON TABLE public.customer_account_categories IS 'The single website category of a customer account. Accounts without websites have no row. needs_review marks accounts whose existing websites span several categories; they keep default pricing until an administrator resolves them.';
COMMENT ON COLUMN public.customer_account_categories.category_changes IS 'History of category changes: [{from,to,at,payment}]. Empty until category changes are offered.';

-- 4. Payment requests and cash payments record the category used for their price.
ALTER TABLE public.customer_payment_requests
  ADD COLUMN account_category_key text CHECK (account_category_key IS NULL OR account_category_key IN ('restaurant','cafe-bakery','personal','e-commerce')),
  ADD COLUMN category_price_id uuid REFERENCES public.customer_plan_category_prices(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.admin_cash_payments
  ADD COLUMN account_category_key text CHECK (account_category_key IS NULL OR account_category_key IN ('restaurant','cafe-bakery','personal','e-commerce'));

CREATE FUNCTION public.reject_payment_category_snapshot_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.account_category_key IS DISTINCT FROM NEW.account_category_key OR OLD.category_price_id IS DISTINCT FROM NEW.category_price_id THEN
    RAISE EXCEPTION 'payment category snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER customer_payment_category_snapshot_immutable
  BEFORE UPDATE ON public.customer_payment_requests
  FOR EACH ROW EXECUTE FUNCTION public.reject_payment_category_snapshot_mutation();

-- 5. Website category, derived from the template a website uses.
CREATE FUNCTION public.website_account_category(target_website_id uuid) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN draft.website_id IS NULL THEN NULL
    WHEN draft.catalog_template_id IN ('restaurant-heritage','restaurant-modern') THEN 'restaurant'
    WHEN draft.catalog_template_id IN ('personal-portfolio','personal-brand','personal-editorial') THEN 'personal'
    WHEN draft.catalog_template_id = 'ecommerce-brutalist' THEN 'e-commerce'
    WHEN draft.catalog_template_id IN ('modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage','sunday-social','butter-crumb','cafe-urban','cafe-heritage') THEN 'cafe-bakery'
    WHEN draft.catalog_template_id LIKE 'generated-%' THEN (
      SELECT CASE WHEN generated.category IN ('restaurant','cafe-bakery','personal') THEN generated.category ELSE NULL END
      FROM public.generated_cafe_templates generated WHERE generated.template_id = draft.catalog_template_id)
    WHEN draft.catalog_template_id IS NULL AND draft.template_key = 'personal' THEN 'personal'
    WHEN draft.catalog_template_id IS NULL AND draft.template_key = 'shared' THEN 'restaurant'
    -- Drafts from before catalog template identity (0070) were all Café content.
    WHEN draft.catalog_template_id IS NULL THEN 'cafe-bakery'
    ELSE NULL
  END
  FROM (SELECT target_website_id AS id) site
  LEFT JOIN public.website_drafts draft ON draft.website_id = site.id
$$;

-- 6. Account migration. Safe to run again: it only adds rows for accounts that have none,
-- never changes an account that already has a category, and refreshes the website
-- categories listed on accounts that still need review.
--   SELECT * FROM public.backfill_customer_account_categories();
CREATE FUNCTION public.backfill_customer_account_categories()
RETURNS TABLE(single_category_accounts integer, assigned_now integer, no_website_accounts integer, needs_review_accounts integer)
LANGUAGE plpgsql AS $$
DECLARE
  inserted_single integer;
BEGIN
  DROP TABLE IF EXISTS pg_temp.account_category_scan;
  CREATE TEMP TABLE account_category_scan ON COMMIT DROP AS
  SELECT customer.id AS customer_id,
    count(site.id) AS website_count,
    array_agg(DISTINCT public.website_account_category(site.id)) FILTER (WHERE site.id IS NOT NULL) AS categories
  FROM public.users customer
  LEFT JOIN public.website_memberships membership ON membership.user_id = customer.id AND membership.role = 'owner'
  LEFT JOIN public.websites site ON site.id = membership.website_id
  WHERE customer.platform_role = 'client'
  GROUP BY customer.id;

  INSERT INTO public.customer_account_categories(customer_id, category_key, chosen_at, source)
  SELECT scan.customer_id, scan.categories[1], clock_timestamp(), 'migration'
  FROM pg_temp.account_category_scan scan
  WHERE scan.website_count > 0 AND cardinality(scan.categories) = 1 AND scan.categories[1] IS NOT NULL
  ON CONFLICT (customer_id) DO NOTHING;
  GET DIAGNOSTICS inserted_single = ROW_COUNT;

  -- Several categories, or a website whose category cannot be determined: flag for review.
  INSERT INTO public.customer_account_categories(customer_id, category_key, chosen_at, source, needs_review, review_categories)
  SELECT scan.customer_id, NULL, NULL, 'migration', true, array_remove(scan.categories, NULL)
  FROM pg_temp.account_category_scan scan
  WHERE scan.website_count > 0 AND (cardinality(scan.categories) > 1 OR scan.categories[1] IS NULL)
  ON CONFLICT (customer_id) DO NOTHING;

  UPDATE public.customer_account_categories account
  SET review_categories = array_remove(scan.categories, NULL), updated_at = clock_timestamp()
  FROM pg_temp.account_category_scan scan
  WHERE account.customer_id = scan.customer_id AND account.needs_review
    AND account.review_categories IS DISTINCT FROM array_remove(scan.categories, NULL);

  RETURN QUERY SELECT
    (SELECT count(*)::integer FROM public.customer_account_categories WHERE category_key IS NOT NULL),
    inserted_single,
    (SELECT count(*)::integer FROM pg_temp.account_category_scan scan WHERE scan.website_count = 0
       AND NOT EXISTS (SELECT 1 FROM public.customer_account_categories account WHERE account.customer_id = scan.customer_id)),
    (SELECT count(*)::integer FROM public.customer_account_categories WHERE needs_review);
END;
$$;

DO $$
DECLARE
  result record;
BEGIN
  SELECT * INTO result FROM public.backfill_customer_account_categories();
  RAISE NOTICE 'Account categories: % with one category (% assigned now), % without websites, % need admin review',
    result.single_category_accounts, result.assigned_now, result.no_website_accounts, result.needs_review_accounts;
END;
$$;

-- 7. Application permissions, kept column-scoped like 0050 and later.
GRANT SELECT ON public.customer_plan_category_prices TO habesha_sites_app;
GRANT UPDATE (amount, updated_by_user_id, updated_at) ON public.customer_plan_category_prices TO habesha_sites_app;
GRANT SELECT, INSERT ON public.customer_plan_category_price_audit_events TO habesha_sites_app;
GRANT SELECT (monthly_checkout_enabled, annual_checkout_enabled), UPDATE (monthly_checkout_enabled, annual_checkout_enabled) ON public.customer_plans TO habesha_sites_app;
GRANT SELECT, INSERT ON public.customer_account_categories TO habesha_sites_app;
GRANT UPDATE (category_key, chosen_at, category_changes, source, needs_review, review_categories, updated_at) ON public.customer_account_categories TO habesha_sites_app;
GRANT SELECT (account_category_key, category_price_id), INSERT (account_category_key, category_price_id) ON public.customer_payment_requests TO habesha_sites_app;
GRANT SELECT (account_category_key), INSERT (account_category_key) ON public.admin_cash_payments TO habesha_sites_app;
GRANT EXECUTE ON FUNCTION public.website_account_category(uuid) TO habesha_sites_app;

-- Rollback guidance: forward-only. To undo before any category price, account category or
-- payment snapshot is written, a reviewed migration may drop the tables, columns, triggers and
-- functions added here. After data exists, dropping them would lose prices and payment history.
