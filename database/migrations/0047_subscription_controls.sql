-- Batch 3 control state lives on the canonical account subscription. Audit
-- history is appended to the existing immutable subscription event stream.
ALTER TABLE public.customer_subscriptions
  ADD COLUMN cancel_at_period_end boolean NOT NULL DEFAULT false,
  ADD COLUMN cancellation_requested_at timestamptz,
  ADD COLUMN scheduled_downgrade_plan_key text,
  ADD COLUMN scheduled_downgrade_configuration_version_id uuid,
  ADD COLUMN scheduled_downgrade_price_version_id uuid,
  ADD COLUMN scheduled_downgrade_billing_period text,
  ADD COLUMN scheduled_downgrade_effective_at timestamptz,
  ADD COLUMN scheduled_downgrade_applied_at timestamptz,
  ADD COLUMN scheduled_billing_period text,
  ADD COLUMN scheduled_billing_price_version_id uuid,
  ADD COLUMN scheduled_billing_effective_at timestamptz,
  ADD COLUMN scheduled_billing_applied_at timestamptz,
  ADD CONSTRAINT customer_subscriptions_cancellation_state_check CHECK (
    (cancel_at_period_end=false AND cancellation_requested_at IS NULL)
    OR (cancel_at_period_end=true AND cancellation_requested_at IS NOT NULL)
  ),
  ADD CONSTRAINT customer_subscriptions_downgrade_state_check CHECK (
    (scheduled_downgrade_plan_key IS NULL AND scheduled_downgrade_configuration_version_id IS NULL
      AND scheduled_downgrade_price_version_id IS NULL AND scheduled_downgrade_billing_period IS NULL
      AND scheduled_downgrade_effective_at IS NULL AND scheduled_downgrade_applied_at IS NULL)
    OR (scheduled_downgrade_plan_key IS NOT NULL AND scheduled_downgrade_configuration_version_id IS NOT NULL
      AND scheduled_downgrade_price_version_id IS NOT NULL AND scheduled_downgrade_billing_period IS NOT NULL
      AND scheduled_downgrade_effective_at IS NOT NULL)
  ),
  ADD CONSTRAINT customer_subscriptions_billing_switch_state_check CHECK (
    (scheduled_billing_period IS NULL AND scheduled_billing_price_version_id IS NULL
      AND scheduled_billing_effective_at IS NULL AND scheduled_billing_applied_at IS NULL)
    OR (scheduled_billing_period IS NOT NULL AND scheduled_billing_price_version_id IS NOT NULL
      AND scheduled_billing_effective_at IS NOT NULL)
  );

ALTER TABLE public.customer_subscriptions
  ADD CONSTRAINT customer_subscriptions_scheduled_downgrade_plan_fk
    FOREIGN KEY(scheduled_downgrade_plan_key) REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_subscriptions_scheduled_downgrade_configuration_fk
    FOREIGN KEY(scheduled_downgrade_configuration_version_id,scheduled_downgrade_plan_key)
    REFERENCES public.customer_plan_configuration_versions(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_subscriptions_scheduled_downgrade_price_fk
    FOREIGN KEY(scheduled_downgrade_price_version_id,scheduled_downgrade_plan_key)
    REFERENCES public.customer_plan_price_versions(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_subscriptions_scheduled_billing_price_fk
    FOREIGN KEY(scheduled_billing_price_version_id,plan_key)
    REFERENCES public.customer_plan_price_versions(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.customer_subscription_events
  ADD COLUMN actor_customer_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_subscription_events
  DROP CONSTRAINT customer_subscription_events_event_type_check;
ALTER TABLE public.customer_subscription_events
  ADD CONSTRAINT customer_subscription_events_event_type_check CHECK(event_type IN (
    'activated','renewed','upgraded','grace_started','expired','business_plus_activated',
    'business_plus_deactivated','business_plus_reactivated','cancellation_scheduled',
    'cancellation_reactivated','downgrade_scheduled','downgrade_cancelled','downgraded',
    'billing_period_switch_scheduled','billing_period_switched'
  ));
