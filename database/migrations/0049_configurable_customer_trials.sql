-- Expand the existing account-wide trial projection and immutable event log.
-- Existing lifecycle/audit rows were constrained to exactly 24 hours, so that
-- duration can be recorded without inventing any historical plan selection.
ALTER TABLE public.customer_lifecycles
  ADD COLUMN trial_duration_seconds integer,
  ADD COLUMN trial_plan_key text,
  ADD COLUMN trial_configuration_version_id uuid,
  ADD COLUMN trial_ended_at timestamptz;

UPDATE public.customer_lifecycles
SET trial_duration_seconds=86400,
    trial_ended_at=CASE WHEN trial_state='expired' THEN trial_expires_at ELSE NULL END
WHERE trial_state IN ('active','expired');

ALTER TABLE public.customer_lifecycles DROP CONSTRAINT customer_lifecycles_check;
ALTER TABLE public.customer_lifecycles
  ADD CONSTRAINT customer_lifecycle_trial_duration_check CHECK (
    (trial_state='none' AND trial_started_at IS NULL AND trial_expires_at IS NULL
      AND trial_duration_seconds IS NULL AND trial_plan_key IS NULL
      AND trial_configuration_version_id IS NULL AND trial_ended_at IS NULL)
    OR (trial_state='active' AND trial_started_at IS NOT NULL AND trial_duration_seconds BETWEEN 86400 AND 31536000
      AND trial_expires_at=trial_started_at+make_interval(secs=>trial_duration_seconds)
      AND trial_ended_at IS NULL AND ((trial_plan_key IS NULL AND trial_configuration_version_id IS NULL)
        OR (trial_plan_key IS NOT NULL AND trial_configuration_version_id IS NOT NULL)))
    OR (trial_state='expired' AND trial_started_at IS NOT NULL AND trial_duration_seconds BETWEEN 86400 AND 31536000
      AND trial_expires_at=trial_started_at+make_interval(secs=>trial_duration_seconds)
      AND trial_ended_at IS NOT NULL AND ((trial_plan_key IS NULL AND trial_configuration_version_id IS NULL)
        OR (trial_plan_key IS NOT NULL AND trial_configuration_version_id IS NOT NULL)))
  );
ALTER TABLE public.customer_lifecycles
  ADD CONSTRAINT customer_lifecycle_trial_plan_fk FOREIGN KEY(trial_configuration_version_id,trial_plan_key)
  REFERENCES public.customer_plan_configuration_versions(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.customer_trial_audit_events
  ADD COLUMN trial_duration_seconds integer,
  ADD COLUMN trial_plan_key text,
  ADD COLUMN trial_configuration_version_id uuid,
  ADD COLUMN trial_ended_at timestamptz;
ALTER TABLE public.customer_trial_audit_events DROP CONSTRAINT customer_trial_audit_events_action_check;
ALTER TABLE public.customer_trial_audit_events DROP CONSTRAINT customer_trial_audit_events_check;
ALTER TABLE public.customer_trial_audit_events
  ADD CONSTRAINT customer_trial_audit_duration_check CHECK (
    (trial_duration_seconds IS NULL AND trial_plan_key IS NULL AND trial_configuration_version_id IS NULL AND trial_ended_at IS NULL)
    OR (trial_duration_seconds BETWEEN 86400 AND 31536000
      AND trial_expires_at=trial_started_at+make_interval(secs=>trial_duration_seconds)
      AND ((trial_plan_key IS NULL AND trial_configuration_version_id IS NULL)
        OR (trial_plan_key IS NOT NULL AND trial_configuration_version_id IS NOT NULL))
      AND ((action IN ('granted','regranted') AND trial_ended_at IS NULL)
        OR (action IN ('expired','converted') AND trial_ended_at IS NOT NULL)))
  );
ALTER TABLE public.customer_trial_audit_events
  ADD CONSTRAINT customer_trial_audit_plan_fk FOREIGN KEY(trial_configuration_version_id,trial_plan_key)
  REFERENCES public.customer_plan_configuration_versions(id,plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.customer_trial_audit_events
  ADD CONSTRAINT customer_trial_audit_events_action_check CHECK(action IN ('granted','regranted','expired','converted'));
