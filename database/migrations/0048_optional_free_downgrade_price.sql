-- Essential remains an available downgrade target even though its legacy price
-- was deactivated and its staged configure_period row is not a purchasable term.
-- A free downgrade snapshots the plan configuration; it must not invent a price.
ALTER TABLE public.customer_subscriptions
  DROP CONSTRAINT customer_subscriptions_downgrade_state_check;

ALTER TABLE public.customer_subscriptions
  ADD CONSTRAINT customer_subscriptions_downgrade_state_check CHECK (
    (scheduled_downgrade_plan_key IS NULL AND scheduled_downgrade_configuration_version_id IS NULL
      AND scheduled_downgrade_price_version_id IS NULL AND scheduled_downgrade_billing_period IS NULL
      AND scheduled_downgrade_effective_at IS NULL AND scheduled_downgrade_applied_at IS NULL)
    OR (scheduled_downgrade_plan_key IS NOT NULL AND scheduled_downgrade_configuration_version_id IS NOT NULL
      AND scheduled_downgrade_effective_at IS NOT NULL AND (
        (scheduled_downgrade_price_version_id IS NOT NULL AND scheduled_downgrade_billing_period IS NOT NULL)
        OR (scheduled_downgrade_plan_key='free' AND scheduled_downgrade_price_version_id IS NULL
          AND scheduled_downgrade_billing_period IS NULL)
      ))
  );
