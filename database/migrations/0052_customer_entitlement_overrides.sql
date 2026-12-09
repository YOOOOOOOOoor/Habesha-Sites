-- Extend existing entitlement overrides to support one customer as a target.
-- Existing plan-scoped rows remain unchanged and continue to target plan_key.
ALTER TABLE public.customer_plan_entitlement_overrides
  ALTER COLUMN plan_key DROP NOT NULL,
  ADD COLUMN customer_user_id uuid,
  ADD CONSTRAINT customer_plan_entitlement_overrides_customer_fk
    FOREIGN KEY (customer_user_id) REFERENCES public.users(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_plan_entitlement_overrides_target_check CHECK (
    (plan_key IS NOT NULL AND customer_user_id IS NULL)
    OR (plan_key IS NULL AND customer_user_id IS NOT NULL)
  );

CREATE INDEX customer_plan_entitlement_overrides_customer_resolution_idx
  ON public.customer_plan_entitlement_overrides
    (customer_user_id, feature_key, starts_at DESC, created_at DESC, id DESC)
  WHERE customer_user_id IS NOT NULL AND cancelled_at IS NULL;

-- Audit events retain their original plan target for existing records. New
-- customer-target events use customer_user_id and leave plan_key null.
ALTER TABLE public.customer_plan_entitlement_audit_events
  ALTER COLUMN plan_key DROP NOT NULL,
  ADD COLUMN customer_user_id uuid,
  ADD CONSTRAINT customer_plan_entitlement_audit_customer_fk
    FOREIGN KEY (customer_user_id) REFERENCES public.users(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_plan_entitlement_audit_target_check CHECK (
    (plan_key IS NOT NULL AND customer_user_id IS NULL)
    OR (plan_key IS NULL AND customer_user_id IS NOT NULL)
  );

CREATE INDEX customer_plan_entitlement_audit_customer_history_idx
  ON public.customer_plan_entitlement_audit_events (customer_user_id, occurred_at DESC, id DESC)
  WHERE customer_user_id IS NOT NULL;

-- Preserve the column-scoped API grants used by this database role.
GRANT SELECT (customer_user_id), INSERT (customer_user_id)
  ON TABLE public.customer_plan_entitlement_overrides TO habesha_sites_app;
GRANT SELECT (customer_user_id), INSERT (customer_user_id)
  ON TABLE public.customer_plan_entitlement_audit_events TO habesha_sites_app;
