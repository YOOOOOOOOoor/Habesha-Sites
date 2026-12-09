-- Mutable schedule state is kept separate from immutable configuration versions.
CREATE TABLE public.customer_plan_configuration_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  configuration_version_id uuid NOT NULL UNIQUE,
  plan_key text NOT NULL,
  effective_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','activated','cancelled')),
  scheduled_by_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  activated_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  cancellation_reason text,
  CONSTRAINT customer_plan_configuration_schedules_version_fk
    FOREIGN KEY (configuration_version_id, plan_key)
    REFERENCES public.customer_plan_configuration_versions(id, plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_configuration_schedules_cancel_check CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by_user_id IS NOT NULL AND cancellation_reason IS NOT NULL AND char_length(cancellation_reason) BETWEEN 1 AND 500)
    OR (status <> 'cancelled' AND cancelled_at IS NULL AND cancelled_by_user_id IS NULL AND cancellation_reason IS NULL)
  ),
  CONSTRAINT customer_plan_configuration_schedules_activation_check CHECK (
    (status = 'activated' AND activated_at IS NOT NULL) OR (status <> 'activated' AND activated_at IS NULL)
  )
);
CREATE UNIQUE INDEX customer_plan_configuration_schedules_pending_time_uq
  ON public.customer_plan_configuration_schedules(plan_key, effective_at) WHERE status = 'pending';
CREATE INDEX customer_plan_configuration_schedules_due_idx
  ON public.customer_plan_configuration_schedules(effective_at, id) WHERE status = 'pending';
CREATE UNIQUE INDEX customer_plan_configuration_audit_activation_once_uq
  ON public.customer_plan_configuration_audit_events(configuration_version_id)
  WHERE action_type = 'activated';

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.customer_plan_configuration_versions
    WHERE lifecycle_status IN ('scheduled','cancelled')
      AND (effective_at IS NULL OR created_by_user_id IS NULL OR reason IS NULL
        OR (lifecycle_status='cancelled' AND (cancelled_at IS NULL OR cancelled_by_user_id IS NULL OR cancellation_reason IS NULL)))
  ) THEN
    RAISE EXCEPTION 'Cannot migrate incomplete scheduled plan configuration lifecycle metadata';
  END IF;
END
$migration$;
INSERT INTO public.customer_plan_configuration_schedules(
  configuration_version_id,plan_key,effective_at,status,scheduled_by_user_id,reason,created_at,activated_at,cancelled_at,cancelled_by_user_id,cancellation_reason
)
SELECT id,plan_key,effective_at,
  CASE lifecycle_status WHEN 'scheduled' THEN 'pending' ELSE 'cancelled' END,
  created_by_user_id,reason,created_at,NULL,cancelled_at,cancelled_by_user_id,cancellation_reason
FROM public.customer_plan_configuration_versions
WHERE lifecycle_status IN ('scheduled','cancelled');

-- The earlier migration granted lifecycle updates on version rows. Revoke those
-- column grants; only schedule rows may have mutable lifecycle state.
REVOKE UPDATE (lifecycle_status, activated_at, cancelled_at, cancelled_by_user_id, cancellation_reason)
  ON public.customer_plan_configuration_versions FROM habesha_sites_app;
GRANT SELECT ON public.customer_plan_configuration_schedules TO habesha_sites_app;
GRANT INSERT (id, configuration_version_id, plan_key, effective_at, status, scheduled_by_user_id, reason)
  ON public.customer_plan_configuration_schedules TO habesha_sites_app;
GRANT UPDATE (status, activated_at, cancelled_at, cancelled_by_user_id, cancellation_reason)
  ON public.customer_plan_configuration_schedules TO habesha_sites_app;
