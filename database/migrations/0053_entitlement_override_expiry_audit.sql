-- Add system-generated expiry audit events without changing existing override
-- rows or the historical audit stream.
ALTER TABLE public.customer_plan_entitlement_audit_events
  ALTER COLUMN actor_user_id DROP NOT NULL,
  DROP CONSTRAINT customer_plan_entitlement_audit_action_check,
  ADD CONSTRAINT customer_plan_entitlement_audit_action_check CHECK (action_type IN (
    'plan_entitlement.updated', 'override.created', 'override.updated',
    'override.cancelled', 'override.expired'
  )),
  ADD CONSTRAINT customer_plan_entitlement_audit_expiry_actor_check CHECK (
    action_type <> 'override.expired' OR actor_user_id IS NULL
  ),
  ADD CONSTRAINT customer_plan_entitlement_audit_expiry_override_check CHECK (
    action_type <> 'override.expired' OR override_id IS NOT NULL
  );

-- The event insert and worker transaction are atomic. This unique partial index
-- is the final database-level guard against duplicate logical expiry events.
CREATE UNIQUE INDEX customer_plan_entitlement_audit_expiry_once_idx
  ON public.customer_plan_entitlement_audit_events (override_id)
  WHERE action_type = 'override.expired';
