-- Keep the existing customer-scoped subscription as one grandfathered account
-- entitlement. New requests, payments and subscriptions carry a website_id.
-- Historical payment and period rows are never copied or assigned to a site.

ALTER TABLE public.customer_plan_change_requests
  ADD COLUMN website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD COLUMN billing_period text CHECK(billing_period IS NULL OR billing_period IN ('monthly','annual'));
ALTER TABLE public.customer_plan_change_requests
  ADD CONSTRAINT customer_plan_change_website_identity
  UNIQUE(id,customer_id,website_id,requested_plan_key);
DROP INDEX public.customer_plan_change_one_active_request;
CREATE UNIQUE INDEX customer_plan_change_one_legacy_active_request
  ON public.customer_plan_change_requests(customer_id)
  WHERE website_id IS NULL AND status IN ('pending','awaiting_payment');
CREATE UNIQUE INDEX customer_plan_change_one_website_active_request
  ON public.customer_plan_change_requests(website_id)
  WHERE website_id IS NOT NULL AND status IN ('pending','awaiting_payment');
CREATE INDEX customer_plan_change_website_recent
  ON public.customer_plan_change_requests(website_id,created_at DESC)
  WHERE website_id IS NOT NULL;

ALTER TABLE public.customer_payment_requests
  ADD COLUMN website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_payment_requests
  ADD CONSTRAINT customer_payment_website_identity
  UNIQUE(id,customer_id,website_id,price_version_id,plan_key);
ALTER TABLE public.customer_payment_requests
  ADD CONSTRAINT customer_payment_website_change_fk
  FOREIGN KEY(plan_change_request_id,customer_id,website_id,plan_key)
  REFERENCES public.customer_plan_change_requests(id,customer_id,website_id,requested_plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX customer_payment_website_recent
  ON public.customer_payment_requests(website_id,submitted_at DESC)
  WHERE website_id IS NOT NULL;

ALTER TABLE public.admin_cash_payments
  ADD COLUMN website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.admin_cash_payments
  DROP CONSTRAINT admin_cash_payment_request_match_fk;
ALTER TABLE public.admin_cash_payments
  ADD CONSTRAINT admin_cash_payment_request_match_fk
  FOREIGN KEY(plan_change_request_id,customer_id,website_id,plan_key)
  REFERENCES public.customer_plan_change_requests(id,customer_id,website_id,requested_plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.admin_cash_payments
  ADD CONSTRAINT admin_cash_payment_website_identity UNIQUE(id,customer_id,website_id,plan_key);

ALTER TABLE public.customer_subscription_events
  ADD COLUMN website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_events
  ADD CONSTRAINT customer_subscription_events_website_identity
  UNIQUE(id,customer_id,website_id,plan_key);

ALTER TABLE public.customer_subscriptions
  ADD COLUMN website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD COLUMN legacy_website_cutoff_at timestamptz;
ALTER TABLE public.customer_subscriptions
  DROP CONSTRAINT customer_subscriptions_customer_id_key;
ALTER TABLE public.customer_subscriptions
  ADD CONSTRAINT customer_subscriptions_website_scope_check
  CHECK(website_id IS NOT NULL OR legacy_website_cutoff_at IS NULL);
CREATE UNIQUE INDEX customer_subscriptions_legacy_customer_unique
  ON public.customer_subscriptions(customer_id) WHERE website_id IS NULL;
CREATE UNIQUE INDEX customer_subscriptions_website_unique
  ON public.customer_subscriptions(website_id) WHERE website_id IS NOT NULL;
ALTER TABLE public.customer_subscriptions
  ADD CONSTRAINT customer_subscriptions_website_identity UNIQUE(id,customer_id,website_id);

-- Snapshot the existing account-wide coverage boundary without rewriting any
-- payment, period, assignment, or event history. Website access resolution
-- limits this entitlement to websites already owned at the cutover instant.
UPDATE public.customer_subscriptions subscription
SET legacy_website_cutoff_at=transaction_timestamp()
WHERE subscription.website_id IS NULL
  AND subscription.status IN ('active','grace')
  AND subscription.plan_key NOT IN ('legacy_free','free','test_plan')
  AND EXISTS (
    SELECT 1 FROM public.customer_subscription_periods period
    LEFT JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=subscription.customer_id
    WHERE period.id=subscription.current_period_id
      AND (COALESCE(lifecycle.subscription_expires_at,period.ends_at) IS NULL OR COALESCE(lifecycle.subscription_expires_at,period.ends_at)>transaction_timestamp())
  );

-- Snapshot the exact sites covered by each legacy account entitlement at
-- cutover. The subscription remains account-scoped; this mapping is only an
-- access boundary and does not copy payment or subscription history.
CREATE TABLE public.customer_legacy_subscription_websites (
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  website_id uuid NOT NULL UNIQUE REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  PRIMARY KEY(subscription_id,website_id),
  FOREIGN KEY(subscription_id,customer_id) REFERENCES public.customer_subscriptions(id,customer_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
INSERT INTO public.customer_legacy_subscription_websites(subscription_id,customer_id,website_id)
SELECT subscription.id,subscription.customer_id,website.id
FROM public.customer_subscriptions subscription
JOIN public.websites website ON website.created_at<=subscription.legacy_website_cutoff_at
JOIN public.website_memberships owner ON owner.website_id=website.id AND owner.user_id=subscription.customer_id AND owner.role='owner' AND owner.created_at<=subscription.legacy_website_cutoff_at AND owner.updated_at<=subscription.legacy_website_cutoff_at
WHERE subscription.website_id IS NULL AND subscription.legacy_website_cutoff_at IS NOT NULL;
CREATE INDEX customer_legacy_subscription_websites_customer_idx ON public.customer_legacy_subscription_websites(customer_id,website_id);
GRANT SELECT ON public.customer_legacy_subscription_websites TO habesha_sites_app;

ALTER TABLE public.customer_subscription_periods
  ADD COLUMN website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods
  ADD CONSTRAINT customer_subscription_period_website_identity
  UNIQUE(id,subscription_id,customer_id,website_id,plan_key);
ALTER TABLE public.customer_subscription_periods
  ADD CONSTRAINT customer_subscription_period_website_subscription_fk
  FOREIGN KEY(subscription_id,customer_id,website_id)
  REFERENCES public.customer_subscriptions(id,customer_id,website_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods
  ADD CONSTRAINT customer_subscription_period_website_payment_fk
  FOREIGN KEY(payment_request_id,customer_id,website_id,price_version_id,plan_key)
  REFERENCES public.customer_payment_requests(id,customer_id,website_id,price_version_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods
  ADD CONSTRAINT customer_subscription_period_website_cash_fk
  FOREIGN KEY(cash_payment_id,customer_id,website_id,plan_key)
  REFERENCES public.admin_cash_payments(id,customer_id,website_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods
  ADD CONSTRAINT customer_subscription_period_website_event_fk
  FOREIGN KEY(source_event_id,customer_id,website_id,plan_key)
  REFERENCES public.customer_subscription_events(id,customer_id,website_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX customer_subscription_periods_website_history
  ON public.customer_subscription_periods(website_id,sequence_number DESC)
  WHERE website_id IS NOT NULL;

COMMENT ON COLUMN public.customer_subscriptions.website_id IS
  'NULL identifies a preserved legacy account subscription; non-NULL identifies one website subscription.';
COMMENT ON COLUMN public.customer_subscriptions.legacy_website_cutoff_at IS
  'Cutover boundary for legacy coverage. Only websites already owned at this instant can use this account entitlement; it is never copied to site subscriptions.';
COMMENT ON COLUMN public.customer_plan_change_requests.website_id IS
  'NULL is a legacy account request; new customer requests require an owned website id.';
COMMENT ON COLUMN public.customer_payment_requests.website_id IS
  'NULL is historical account billing; new customer payments are associated with one website.';

-- Preserve the existing column-scoped permission model for the application role.
GRANT SELECT (website_id,billing_period), INSERT (website_id,billing_period) ON public.customer_plan_change_requests TO habesha_sites_app;
GRANT SELECT (website_id), INSERT (website_id) ON public.customer_payment_requests TO habesha_sites_app;
GRANT SELECT (website_id), INSERT (website_id) ON public.admin_cash_payments TO habesha_sites_app;
GRANT SELECT (website_id,legacy_website_cutoff_at), INSERT (website_id), UPDATE (website_id) ON public.customer_subscriptions TO habesha_sites_app;
GRANT SELECT (website_id), INSERT (website_id) ON public.customer_subscription_events TO habesha_sites_app;
GRANT SELECT (website_id), INSERT (website_id) ON public.customer_subscription_periods TO habesha_sites_app;
