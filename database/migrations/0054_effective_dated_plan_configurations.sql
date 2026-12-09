ALTER TABLE public.customer_plan_configuration_versions
  ADD COLUMN lifecycle_status text NOT NULL DEFAULT 'active',
  ADD COLUMN effective_at timestamptz,
  ADD COLUMN created_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD COLUMN reason text,
  ADD COLUMN activated_at timestamptz,
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD COLUMN cancellation_reason text,
  ADD CONSTRAINT customer_plan_configuration_versions_status_check CHECK (lifecycle_status IN ('active','scheduled','cancelled')),
  ADD CONSTRAINT customer_plan_configuration_versions_reason_check CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500),
  ADD CONSTRAINT customer_plan_configuration_versions_cancel_check CHECK (
    (lifecycle_status <> 'cancelled' AND cancelled_at IS NULL AND cancelled_by_user_id IS NULL AND cancellation_reason IS NULL)
    OR (lifecycle_status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by_user_id IS NOT NULL AND cancellation_reason IS NOT NULL)
  );

CREATE UNIQUE INDEX customer_plan_configuration_versions_scheduled_time_uq
  ON public.customer_plan_configuration_versions(plan_key, effective_at)
  WHERE lifecycle_status = 'scheduled';
CREATE INDEX customer_plan_configuration_versions_pending_idx
  ON public.customer_plan_configuration_versions(effective_at, id)
  WHERE lifecycle_status = 'scheduled';

CREATE TABLE public.customer_plan_configuration_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  configuration_version_id uuid NOT NULL REFERENCES public.customer_plan_configuration_versions(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  plan_key text NOT NULL REFERENCES public.customer_plans(plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action_type text NOT NULL CHECK (action_type IN ('scheduled','activated','cancelled')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  before_configuration jsonb,
  after_configuration jsonb NOT NULL CHECK (jsonb_typeof(after_configuration) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX customer_plan_configuration_audit_history_idx
  ON public.customer_plan_configuration_audit_events(plan_key, occurred_at DESC, id DESC);
CREATE FUNCTION public.reject_customer_plan_configuration_audit_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'plan configuration audit events are immutable' USING ERRCODE = '55000'; END; $$;
CREATE TRIGGER customer_plan_configuration_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_plan_configuration_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_configuration_audit_mutation();

GRANT SELECT ON public.customer_plan_configuration_versions TO habesha_sites_app;
GRANT INSERT (id, plan_key, version_number, display_name, website_limit, feature_snapshot, provenance, lifecycle_status, effective_at, created_by_user_id, reason)
  ON public.customer_plan_configuration_versions TO habesha_sites_app;
GRANT UPDATE (lifecycle_status, activated_at, cancelled_at, cancelled_by_user_id, cancellation_reason)
  ON public.customer_plan_configuration_versions TO habesha_sites_app;
GRANT SELECT ON public.customer_plan_configuration_audit_events TO habesha_sites_app;
GRANT INSERT (configuration_version_id, plan_key, actor_user_id, action_type, reason, before_configuration, after_configuration)
  ON public.customer_plan_configuration_audit_events TO habesha_sites_app;
