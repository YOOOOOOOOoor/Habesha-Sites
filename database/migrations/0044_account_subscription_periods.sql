-- Canonical account-wide subscription history. Legacy assignment/lifecycle/payment
-- tables remain compatibility projections; this migration never rewrites them.
CREATE TABLE public.customer_plan_configuration_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  version_number integer NOT NULL CHECK (version_number > 0),
  display_name text NOT NULL,
  website_limit integer CHECK (website_limit IS NULL OR website_limit >= 0),
  feature_snapshot jsonb NOT NULL CHECK (jsonb_typeof(feature_snapshot) = 'object'),
  provenance text NOT NULL CHECK (provenance IN ('cutover_current','admin_update')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(plan_key, version_number), UNIQUE(id, plan_key)
);
ALTER TABLE public.customer_plans ADD COLUMN current_configuration_version_id uuid;
ALTER TABLE public.customer_plans ADD CONSTRAINT customer_plans_current_configuration_fk
  FOREIGN KEY(current_configuration_version_id,plan_key)
  REFERENCES public.customer_plan_configuration_versions(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT;

INSERT INTO public.customer_plan_configuration_versions(plan_key,version_number,display_name,website_limit,feature_snapshot,provenance)
SELECT plan.plan_key,1,plan.display_name,plan.website_limit,
       coalesce(jsonb_object_agg(entitlement.feature_key,entitlement.value) FILTER(WHERE entitlement.feature_key IS NOT NULL),'{}'::jsonb),
       'cutover_current'
FROM public.customer_plans plan LEFT JOIN public.customer_plan_entitlements entitlement USING(plan_key)
GROUP BY plan.plan_key,plan.display_name,plan.website_limit;
UPDATE public.customer_plans plan SET current_configuration_version_id=version.id
FROM public.customer_plan_configuration_versions version
WHERE version.plan_key=plan.plan_key AND version.version_number=1;

CREATE TABLE public.customer_plan_price_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_price_id uuid REFERENCES public.customer_plan_prices(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  source_payment_request_id uuid UNIQUE REFERENCES public.customer_payment_requests(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  source_cash_payment_id uuid UNIQUE REFERENCES public.admin_cash_payments(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
  billing_period text CHECK(billing_period IS NULL OR billing_period ~ '^[a-z][a-z0-9_-]{1,31}$'),
  amount numeric(12,2) NOT NULL CHECK(amount >= 0),
  purchasable boolean NOT NULL,
  provenance text NOT NULL CHECK(provenance IN ('cutover_catalog','admin_update','legacy_payment_snapshot','legacy_cash_terms_partial')),
  source_recorded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK((provenance='legacy_cash_terms_partial' AND billing_period IS NULL) OR (provenance<>'legacy_cash_terms_partial' AND billing_period IS NOT NULL)),
  CHECK(NOT purchasable OR (amount>0 AND ((plan_key IN ('free','basic') AND billing_period='annual') OR (plan_key='premium' AND billing_period='manual')))),
  UNIQUE(id,plan_key), UNIQUE(id,source_price_id,plan_key)
);
-- Cash payment rows are immutable. These candidate keys let their snapshot
-- versions and subscription periods reference the original row without adding
-- or backfilling a price_version_id on that historical record.
ALTER TABLE public.admin_cash_payments
  ADD CONSTRAINT admin_cash_payment_customer_plan_identity UNIQUE(id,customer_id,plan_key),
  ADD CONSTRAINT admin_cash_payment_price_plan_identity UNIQUE(id,price_id,plan_key);
ALTER TABLE public.customer_plan_price_versions
  ADD CONSTRAINT customer_plan_price_versions_cash_identity UNIQUE(id,source_cash_payment_id,plan_key),
  ADD CONSTRAINT customer_plan_price_versions_cash_source_fk
    FOREIGN KEY(source_cash_payment_id,source_price_id,plan_key)
    REFERENCES public.admin_cash_payments(id,price_id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_plan_prices ADD COLUMN current_price_version_id uuid;
ALTER TABLE public.customer_plan_prices ADD CONSTRAINT customer_plan_prices_current_version_fk
  FOREIGN KEY(current_price_version_id,id,plan_key) REFERENCES public.customer_plan_price_versions(id,source_price_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
INSERT INTO public.customer_plan_price_versions(source_price_id,plan_key,currency,billing_period,amount,purchasable,provenance)
SELECT id,plan_key,currency,billing_period,amount,
       is_active AND amount>0 AND ((plan_key IN ('free','basic') AND billing_period='annual') OR (plan_key='premium' AND billing_period='manual')), 'cutover_catalog'
FROM public.customer_plan_prices;
UPDATE public.customer_plan_prices price SET current_price_version_id=version.id
FROM public.customer_plan_price_versions version WHERE version.source_price_id=price.id;

ALTER TABLE public.customer_payment_requests ADD COLUMN price_version_id uuid;
ALTER TABLE public.customer_payment_requests ADD CONSTRAINT customer_payment_price_version_fk
  FOREIGN KEY(price_version_id,price_id,plan_key) REFERENCES public.customer_plan_price_versions(id,source_price_id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT;
UPDATE public.customer_payment_requests payment SET price_version_id=price.current_price_version_id
FROM public.customer_plan_prices price WHERE price.id=payment.price_id;
ALTER TABLE public.customer_payment_requests ADD CONSTRAINT customer_payment_version_identity UNIQUE(id,customer_id,price_version_id,plan_key);
-- Payment/cash rows are the strongest evidence for legacy purchase terms. Give
-- each an immutable non-purchasable version instead of assuming its old price
-- row still represents the price at purchase time.
INSERT INTO public.customer_plan_price_versions(source_price_id,source_payment_request_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at)
SELECT payment.price_id,payment.id,payment.plan_key,payment.currency,payment.billing_period,payment.amount,false,'legacy_payment_snapshot',payment.submitted_at
FROM public.customer_payment_requests payment;
UPDATE public.customer_payment_requests payment SET price_version_id=version.id
FROM public.customer_plan_price_versions version WHERE version.source_payment_request_id=payment.id;
INSERT INTO public.customer_plan_price_versions(source_price_id,source_cash_payment_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at)
SELECT cash.price_id,cash.id,cash.plan_key,cash.currency,NULL,cash.amount,false,'legacy_cash_terms_partial',cash.paid_at
FROM public.admin_cash_payments cash;

CREATE TABLE public.customer_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  status text NOT NULL CHECK(status IN ('awaiting_payment','active','expired','cancelled','manually_deactivated')),
  current_period_id uuid,
  provenance text NOT NULL CHECK(provenance IN ('legacy_projection','canonical_activation')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(id,customer_id)
);
ALTER TABLE public.customer_subscription_events ADD CONSTRAINT customer_subscription_events_identity UNIQUE(id,customer_id,plan_key);
CREATE TABLE public.customer_subscription_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sequence_number integer NOT NULL CHECK(sequence_number > 0),
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_display_name text NOT NULL,
  billing_period text,
  configuration_version_id uuid,
  price_version_id uuid,
  started_at timestamptz NOT NULL,
  ends_at timestamptz,
  purchased_at timestamptz,
  source_kind text NOT NULL CHECK(source_kind IN ('payment','cash','manual','legacy_inferred')),
  provenance text NOT NULL CHECK(provenance IN ('subscription_event','migration_0028_inferred','manual_event','canonical_activation')),
  benefit_provenance text NOT NULL CHECK(benefit_provenance IN ('verified_version','legacy_cutover_current','unknown_legacy')),
  benefit_snapshot jsonb,
  payment_request_id uuid REFERENCES public.customer_payment_requests(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  cash_payment_id uuid REFERENCES public.admin_cash_payments(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  source_event_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(ends_at IS NULL OR ends_at > started_at),
  CHECK(jsonb_typeof(benefit_snapshot)='object' OR benefit_snapshot IS NULL),
  CHECK((source_kind='payment' AND payment_request_id IS NOT NULL AND cash_payment_id IS NULL)
     OR (source_kind='cash' AND cash_payment_id IS NOT NULL AND payment_request_id IS NULL)
     OR (source_kind IN ('manual','legacy_inferred') AND payment_request_id IS NULL AND cash_payment_id IS NULL)),
  UNIQUE(subscription_id,sequence_number), UNIQUE(id,subscription_id), UNIQUE(id,customer_id,plan_key),
  UNIQUE(payment_request_id), UNIQUE(cash_payment_id)
);
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_configuration_fk
  FOREIGN KEY(configuration_version_id,plan_key) REFERENCES public.customer_plan_configuration_versions(id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_price_fk
  FOREIGN KEY(price_version_id,plan_key) REFERENCES public.customer_plan_price_versions(id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_account_fk
  FOREIGN KEY(subscription_id,customer_id) REFERENCES public.customer_subscriptions(id,customer_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_event_identity_fk
  FOREIGN KEY(source_event_id,customer_id,plan_key) REFERENCES public.customer_subscription_events(id,customer_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_payment_identity_fk
  FOREIGN KEY(payment_request_id,customer_id,price_version_id,plan_key) REFERENCES public.customer_payment_requests(id,customer_id,price_version_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_cash_identity_fk
  FOREIGN KEY(cash_payment_id,customer_id,plan_key) REFERENCES public.admin_cash_payments(id,customer_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_periods ADD CONSTRAINT customer_subscription_periods_cash_price_version_fk
  FOREIGN KEY(price_version_id,cash_payment_id,plan_key) REFERENCES public.customer_plan_price_versions(id,source_cash_payment_id,plan_key)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscriptions ADD CONSTRAINT customer_subscriptions_current_period_fk
  FOREIGN KEY(current_period_id,id) REFERENCES public.customer_subscription_periods(id,subscription_id)
  ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX customer_subscription_periods_customer_history ON public.customer_subscription_periods(customer_id,sequence_number DESC);
CREATE INDEX customer_subscriptions_status_idx ON public.customer_subscriptions(status,updated_at);

CREATE TABLE public.customer_subscription_history_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_request_id uuid NOT NULL UNIQUE REFERENCES public.customer_payment_requests(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  exception_type text NOT NULL CHECK(exception_type='approved_payment_without_subscription_event'),
  details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.customer_subscription_event_period_links (
  event_id uuid PRIMARY KEY,
  period_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  plan_key text NOT NULL,
  FOREIGN KEY(event_id,customer_id,plan_key) REFERENCES public.customer_subscription_events(id,customer_id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(period_id,customer_id,plan_key) REFERENCES public.customer_subscription_periods(id,customer_id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.customer_subscription_period_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES public.customer_subscription_periods(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  source_event_id uuid UNIQUE REFERENCES public.customer_subscription_events(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  adjustment_type text NOT NULL CHECK(adjustment_type IN ('boundary_correction','benefit_correction','administrative_note')),
  actor_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
  details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_subscription_period_adjustments_period ON public.customer_subscription_period_adjustments(period_id,created_at,id);

-- Preserve all event-backed periods, labeling unpriced manual events accurately.
INSERT INTO public.customer_subscriptions(customer_id,plan_key,status,provenance)
SELECT lifecycle.customer_id,assignment.plan_key,lifecycle.subscription_state,'legacy_projection'
FROM public.customer_lifecycles lifecycle JOIN public.customer_plan_assignments assignment ON assignment.user_id=lifecycle.customer_id
ON CONFLICT(customer_id) DO NOTHING;
WITH source AS (
 SELECT event.*, sub.id subscription_id, config.id config_id, config.display_name,
        coalesce(payment.price_version_id,cash_version.id) price_version_id,
        CASE WHEN event.payment_request_id IS NOT NULL THEN 'payment' WHEN event.cash_payment_id IS NOT NULL THEN 'cash' ELSE 'manual' END source_kind,
        row_number() OVER(PARTITION BY event.customer_id ORDER BY event.occurred_at,event.id) sequence_number
 FROM public.customer_subscription_events event
 JOIN public.customer_subscriptions sub ON sub.customer_id=event.customer_id
 JOIN public.customer_plan_configuration_versions config ON config.plan_key=event.plan_key AND config.version_number=1
 LEFT JOIN public.customer_payment_requests payment ON payment.id=event.payment_request_id
 LEFT JOIN public.admin_cash_payments cash ON cash.id=event.cash_payment_id
 LEFT JOIN public.customer_plan_price_versions cash_version ON cash_version.source_cash_payment_id=cash.id
 WHERE event.started_at IS NOT NULL
   AND event.event_type IN ('activated','renewed','business_plus_activated','business_plus_reactivated')
), inserted AS (
 INSERT INTO public.customer_subscription_periods(subscription_id,customer_id,sequence_number,plan_key,plan_display_name,billing_period,configuration_version_id,price_version_id,started_at,ends_at,purchased_at,source_kind,provenance,benefit_provenance,benefit_snapshot,payment_request_id,cash_payment_id,source_event_id)
 SELECT source.subscription_id,source.customer_id,source.sequence_number,source.plan_key,source.display_name,
        coalesce(payment.billing_period,price_version.billing_period),NULL::uuid,source.price_version_id,source.started_at,source.expires_at,
        coalesce(payment.reviewed_at,cash.paid_at),source.source_kind,
        CASE WHEN source.event_type LIKE 'business_plus_%' AND source.source_kind='manual' THEN 'manual_event' ELSE 'subscription_event' END,
        'unknown_legacy',NULL,source.payment_request_id,source.cash_payment_id,source.id
 FROM source LEFT JOIN public.customer_payment_requests payment ON payment.id=source.payment_request_id
 LEFT JOIN public.admin_cash_payments cash ON cash.id=source.cash_payment_id
 LEFT JOIN public.customer_plan_price_versions price_version ON price_version.id=source.price_version_id
 ON CONFLICT DO NOTHING RETURNING id,subscription_id,source_event_id
)
INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key)
SELECT inserted.source_event_id,inserted.id,period.customer_id,period.plan_key FROM inserted JOIN public.customer_subscription_periods period ON period.id=inserted.id ON CONFLICT DO NOTHING;

-- Expiry/deactivation are lifecycle events on an existing period, not another
-- purchased period. Link them to the latest matching period without rewriting it.
WITH lifecycle_links AS (
 SELECT event.id event_id,period.id period_id,event.customer_id,event.plan_key,
        row_number() OVER(PARTITION BY event.id ORDER BY period.sequence_number DESC) AS rank
 FROM public.customer_subscription_events event
 JOIN public.customer_subscriptions sub ON sub.customer_id=event.customer_id
 JOIN public.customer_subscription_periods period ON period.subscription_id=sub.id AND period.plan_key=event.plan_key
 WHERE event.event_type IN ('expired','business_plus_deactivated')
   AND coalesce(event.started_at,event.occurred_at)<=event.occurred_at
   AND period.started_at<=event.occurred_at
   AND (period.ends_at IS NULL OR period.ends_at=event.expires_at OR period.ends_at>=event.occurred_at)
)
INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key)
SELECT event_id,period_id,customer_id,plan_key FROM lifecycle_links WHERE rank=1 ON CONFLICT(event_id) DO NOTHING;
INSERT INTO public.customer_subscription_period_adjustments(period_id,source_event_id,adjustment_type,actor_user_id,reason,details)
SELECT link.period_id,event.id,'boundary_correction',event.actor_admin_user_id,
       coalesce(event.reason,'Legacy Business Plus deactivation boundary from immutable event history.'),
       jsonb_build_object('effective_ends_at',event.occurred_at,'source','customer_subscription_events')
FROM public.customer_subscription_events event
JOIN public.customer_subscription_event_period_links link ON link.event_id=event.id
WHERE event.event_type='business_plus_deactivated'
ON CONFLICT(source_event_id) DO NOTHING;

-- Migration 0028's assignment-derived annual boundaries are explicitly inferred,
-- not represented as verified purchases. Only active finite lifecycle terms qualify.
WITH inferred AS (
 SELECT sub.id subscription_id,lifecycle.customer_id,assignment.plan_key,plan.display_name,
        lifecycle.subscription_started_at started_at,lifecycle.subscription_expires_at ends_at,
        coalesce((SELECT max(existing.sequence_number)+1 FROM public.customer_subscription_periods existing WHERE existing.subscription_id=sub.id),1) sequence_number
 FROM public.customer_lifecycles lifecycle JOIN public.customer_plan_assignments assignment ON assignment.user_id=lifecycle.customer_id
 JOIN public.customer_plans plan ON plan.plan_key=assignment.plan_key
 JOIN public.customer_subscriptions sub ON sub.customer_id=lifecycle.customer_id
 WHERE lifecycle.subscription_state='active' AND lifecycle.subscription_started_at IS NOT NULL
   AND lifecycle.subscription_expires_at IS NOT NULL AND assignment.plan_key IN ('free','basic')
   AND NOT EXISTS(SELECT 1 FROM public.customer_subscription_periods period WHERE period.subscription_id=sub.id AND period.plan_key=assignment.plan_key AND period.started_at=lifecycle.subscription_started_at AND period.ends_at=lifecycle.subscription_expires_at)
)
INSERT INTO public.customer_subscription_periods(subscription_id,customer_id,sequence_number,plan_key,plan_display_name,started_at,ends_at,source_kind,provenance,benefit_provenance)
SELECT subscription_id,customer_id,greatest(sequence_number,1),plan_key,display_name,started_at,ends_at,'legacy_inferred','migration_0028_inferred','legacy_cutover_current'
FROM inferred ON CONFLICT DO NOTHING;

UPDATE public.customer_subscriptions sub SET current_period_id=period.id
FROM public.customer_subscription_periods period
WHERE period.subscription_id=sub.id AND sub.status='active'
  AND period.plan_key=sub.plan_key AND period.started_at <= transaction_timestamp() AND (period.ends_at IS NULL OR period.ends_at > transaction_timestamp())
  AND NOT EXISTS(SELECT 1 FROM public.customer_subscription_periods newer WHERE newer.subscription_id=period.subscription_id AND newer.sequence_number>period.sequence_number
    AND newer.started_at<=transaction_timestamp() AND (newer.ends_at IS NULL OR newer.ends_at>transaction_timestamp()));

-- The current benefits are retained for currently active accounts, but expressly
-- recorded as cutover-time state rather than as evidence of purchase-time terms.
UPDATE public.customer_subscription_periods period
SET benefit_provenance='legacy_cutover_current',
    configuration_version_id=config.id,
    benefit_snapshot=config.feature_snapshot
FROM public.customer_subscriptions sub,public.customer_plans plan,public.customer_plan_configuration_versions config
WHERE period.subscription_id=sub.id AND sub.current_period_id=period.id
  AND plan.plan_key=period.plan_key AND config.id=plan.current_configuration_version_id;

-- Record the known approved August payment exception without assigning dates.
INSERT INTO public.customer_subscription_history_exceptions(payment_request_id,exception_type,details)
SELECT payment.id,'approved_payment_without_subscription_event',
       jsonb_build_object('billing_period',payment.billing_period,'amount',payment.amount,'currency',btrim(payment.currency),'plan_key',payment.plan_key,'period_dates','unknown','reason','No matching immutable subscription event exists; dates are intentionally not inferred.')
FROM public.customer_payment_requests payment
WHERE payment.status='approved' AND payment.billing_period='august'
  AND NOT EXISTS(SELECT 1 FROM public.customer_subscription_events event WHERE event.payment_request_id=payment.id)
ON CONFLICT(payment_request_id) DO NOTHING;

CREATE FUNCTION public.reject_customer_subscription_period_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer subscription periods are immutable'; END; $$;
CREATE TRIGGER customer_subscription_periods_immutable BEFORE UPDATE OR DELETE ON public.customer_subscription_periods FOR EACH ROW EXECUTE FUNCTION public.reject_customer_subscription_period_mutation();
CREATE FUNCTION public.reject_customer_plan_version_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'customer plan versions are immutable'; END; $$;
CREATE TRIGGER customer_plan_configuration_versions_immutable BEFORE UPDATE OR DELETE ON public.customer_plan_configuration_versions FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_version_mutation();
CREATE TRIGGER customer_plan_price_versions_immutable BEFORE UPDATE OR DELETE ON public.customer_plan_price_versions FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_version_mutation();
CREATE FUNCTION public.reject_new_subscription_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'subscription history records are immutable'; END; $$;
CREATE TRIGGER customer_subscription_history_exceptions_immutable BEFORE UPDATE OR DELETE ON public.customer_subscription_history_exceptions FOR EACH ROW EXECUTE FUNCTION public.reject_new_subscription_history_mutation();
CREATE TRIGGER customer_subscription_event_period_links_immutable BEFORE UPDATE OR DELETE ON public.customer_subscription_event_period_links FOR EACH ROW EXECUTE FUNCTION public.reject_new_subscription_history_mutation();
CREATE TRIGGER customer_subscription_period_adjustments_immutable BEFORE UPDATE OR DELETE ON public.customer_subscription_period_adjustments FOR EACH ROW EXECUTE FUNCTION public.reject_new_subscription_history_mutation();

-- Migration 0013 and 0024 create the plan assignment and lifecycle from their
-- user-insert triggers. Alphabetical trigger order lets this initialize the
-- canonical account projection in the same user-creation transaction.
CREATE FUNCTION public.initialize_customer_account_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.platform_role='client' THEN
    INSERT INTO public.customer_subscriptions(customer_id,plan_key,status,provenance)
    SELECT lifecycle.customer_id,assignment.plan_key,lifecycle.subscription_state,'legacy_projection'
    FROM public.customer_lifecycles lifecycle
    JOIN public.customer_plan_assignments assignment ON assignment.user_id=lifecycle.customer_id
    WHERE lifecycle.customer_id=NEW.id
    ON CONFLICT(customer_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_initialize_customer_subscription_after_insert
  AFTER INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION public.initialize_customer_account_subscription();
