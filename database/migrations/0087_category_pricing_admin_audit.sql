-- Admin audit trails for Plans & pricing (Phase 2): monthly/yearly checkout changes and
-- account website-category decisions. Also dates migrated account categories from the
-- account's first website, as agreed for the account migration.

CREATE TABLE public.customer_plan_checkout_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  previous_monthly_enabled boolean NOT NULL,
  previous_annual_enabled boolean NOT NULL,
  monthly_enabled boolean NOT NULL,
  annual_enabled boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_plan_checkout_audit_recent_idx ON public.customer_plan_checkout_audit_events(occurred_at DESC);

CREATE TABLE public.customer_account_category_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE CASCADE,
  admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('review_resolved')),
  previous_category_key text,
  previous_review_categories text[] NOT NULL DEFAULT '{}'::text[],
  category_key text NOT NULL CHECK (category_key IN ('restaurant','cafe-bakery','personal','e-commerce')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_account_category_audit_customer_idx ON public.customer_account_category_audit_events(customer_id, occurred_at DESC);

CREATE FUNCTION public.reject_admin_pricing_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit events are immutable';
END;
$$;
CREATE TRIGGER customer_plan_checkout_audit_immutable BEFORE UPDATE OR DELETE ON public.customer_plan_checkout_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_admin_pricing_audit_mutation();
CREATE TRIGGER customer_account_category_audit_immutable BEFORE UPDATE ON public.customer_account_category_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_admin_pricing_audit_mutation();

-- Categories set by the account migration were chosen when the first website was created.
UPDATE public.customer_account_categories account
SET chosen_at = first_site.created_at, updated_at = clock_timestamp()
FROM (
  SELECT membership.user_id, min(site.created_at) AS created_at
  FROM public.website_memberships membership
  JOIN public.websites site ON site.id = membership.website_id
  WHERE membership.role = 'owner'
  GROUP BY membership.user_id
) first_site
WHERE account.customer_id = first_site.user_id AND account.source = 'migration' AND account.category_key IS NOT NULL;

-- Later runs of the account migration also date new categories from the first website.
CREATE OR REPLACE FUNCTION public.backfill_customer_account_categories()
RETURNS TABLE(single_category_accounts integer, assigned_now integer, no_website_accounts integer, needs_review_accounts integer)
LANGUAGE plpgsql AS $$
DECLARE
  inserted_single integer;
BEGIN
  DROP TABLE IF EXISTS pg_temp.account_category_scan;
  CREATE TEMP TABLE account_category_scan ON COMMIT DROP AS
  SELECT customer.id AS customer_id,
    count(site.id) AS website_count,
    min(site.created_at) AS first_website_at,
    array_agg(DISTINCT public.website_account_category(site.id)) FILTER (WHERE site.id IS NOT NULL) AS categories
  FROM public.users customer
  LEFT JOIN public.website_memberships membership ON membership.user_id = customer.id AND membership.role = 'owner'
  LEFT JOIN public.websites site ON site.id = membership.website_id
  WHERE customer.platform_role = 'client'
  GROUP BY customer.id;

  INSERT INTO public.customer_account_categories(customer_id, category_key, chosen_at, source)
  SELECT scan.customer_id, scan.categories[1], COALESCE(scan.first_website_at, clock_timestamp()), 'migration'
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

GRANT SELECT, INSERT ON public.customer_plan_checkout_audit_events TO habesha_sites_app;
GRANT SELECT, INSERT ON public.customer_account_category_audit_events TO habesha_sites_app;
