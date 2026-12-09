-- Customer activation creates an immutable Test Plan configuration snapshot.
-- Preserve both existing provenance values and all existing configuration rows.
ALTER TABLE public.customer_plan_configuration_versions
  DROP CONSTRAINT customer_plan_configuration_versions_provenance_check;

ALTER TABLE public.customer_plan_configuration_versions
  ADD CONSTRAINT customer_plan_configuration_versions_provenance_check
  CHECK (provenance IN ('cutover_current','admin_update','customer_activation'));
