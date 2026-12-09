CREATE TABLE public.customer_plan_entitlements (
  plan_key text NOT NULL,
  feature_key text NOT NULL,
  value jsonb NOT NULL,
  updated_by_user_id uuid,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_plan_entitlements_pk PRIMARY KEY (plan_key, feature_key),
  CONSTRAINT customer_plan_entitlements_plan_fk FOREIGN KEY (plan_key)
    REFERENCES public.customer_plans (plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlements_actor_fk FOREIGN KEY (updated_by_user_id)
    REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlements_feature_key_check CHECK (feature_key ~ '^[a-z][a-z0-9_]{1,79}$'),
  CONSTRAINT customer_plan_entitlements_value_type_check CHECK (jsonb_typeof(value) IN ('boolean', 'number', 'null')),
  CONSTRAINT customer_plan_entitlements_value_limit_check CHECK (
    jsonb_typeof(value) <> 'number' OR
    ((value #>> '{}') ~ '^(0|[1-9][0-9]*)$' AND (value #>> '{}')::numeric <= 9007199254740991)
  )
);

-- Copy the established website caps; NULL remains the existing unlimited representation.
INSERT INTO public.customer_plan_entitlements (plan_key, feature_key, value)
SELECT plan_key, 'website_limit', COALESCE(to_jsonb(website_limit), 'null'::jsonb)
FROM public.customer_plans;

INSERT INTO public.customer_plan_entitlements (plan_key, feature_key, value)
SELECT plan.plan_key, feature.feature_key, feature.value
FROM public.customer_plans AS plan
CROSS JOIN (VALUES
  ('custom_pages', 'free', 'false'::jsonb), ('custom_pages', 'basic', 'true'::jsonb), ('custom_pages', 'premium', 'true'::jsonb),
  ('advanced_design', 'free', 'true'::jsonb), ('advanced_design', 'basic', 'true'::jsonb), ('advanced_design', 'premium', 'true'::jsonb),
  ('remove_branding', 'free', 'false'::jsonb), ('remove_branding', 'basic', 'false'::jsonb), ('remove_branding', 'premium', 'true'::jsonb),
  ('visitor_analytics', 'free', 'false'::jsonb), ('visitor_analytics', 'basic', 'false'::jsonb), ('visitor_analytics', 'premium', 'true'::jsonb),
  ('customer_reviews', 'free', 'false'::jsonb), ('customer_reviews', 'basic', 'false'::jsonb), ('customer_reviews', 'premium', 'true'::jsonb),
  ('menu_item_limit', 'free', 'null'::jsonb), ('menu_item_limit', 'basic', 'null'::jsonb), ('menu_item_limit', 'premium', 'null'::jsonb),
  ('menu_category_limit', 'free', 'null'::jsonb), ('menu_category_limit', 'basic', 'null'::jsonb), ('menu_category_limit', 'premium', 'null'::jsonb),
  ('gallery_image_limit', 'free', 'null'::jsonb), ('gallery_image_limit', 'basic', 'null'::jsonb), ('gallery_image_limit', 'premium', 'null'::jsonb),
  ('team_member_limit', 'free', 'null'::jsonb), ('team_member_limit', 'basic', 'null'::jsonb), ('team_member_limit', 'premium', 'null'::jsonb)
) AS feature(feature_key, feature_plan_key, value)
WHERE plan.plan_key = feature.feature_plan_key;

CREATE TABLE public.customer_plan_entitlement_overrides (
  id uuid PRIMARY KEY,
  plan_key text NOT NULL,
  feature_key text NOT NULL,
  value jsonb NOT NULL,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by_user_id uuid,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text,
  cancelled_at timestamptz,
  cancelled_by_user_id uuid,
  cancellation_reason text,
  CONSTRAINT customer_plan_entitlement_overrides_plan_fk FOREIGN KEY (plan_key)
    REFERENCES public.customer_plans (plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_overrides_creator_fk FOREIGN KEY (created_by_user_id)
    REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_overrides_updater_fk FOREIGN KEY (updated_by_user_id)
    REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_overrides_canceller_fk FOREIGN KEY (cancelled_by_user_id)
    REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_overrides_feature_key_check CHECK (feature_key ~ '^[a-z][a-z0-9_]{1,79}$'),
  CONSTRAINT customer_plan_entitlement_overrides_value_type_check CHECK (jsonb_typeof(value) IN ('boolean', 'number', 'null')),
  CONSTRAINT customer_plan_entitlement_overrides_value_limit_check CHECK (
    jsonb_typeof(value) <> 'number' OR
    ((value #>> '{}') ~ '^(0|[1-9][0-9]*)$' AND (value #>> '{}')::numeric <= 9007199254740991)
  ),
  CONSTRAINT customer_plan_entitlement_overrides_window_check CHECK (expires_at > starts_at),
  CONSTRAINT customer_plan_entitlement_overrides_reason_check CHECK (reason IS NULL OR char_length(reason) <= 500),
  CONSTRAINT customer_plan_entitlement_overrides_cancel_check CHECK (
    (cancelled_at IS NULL AND cancelled_by_user_id IS NULL AND cancellation_reason IS NULL)
    OR (cancelled_at IS NOT NULL AND cancelled_by_user_id IS NOT NULL)
  ),
  CONSTRAINT customer_plan_entitlement_overrides_cancel_reason_check CHECK (cancellation_reason IS NULL OR char_length(cancellation_reason) <= 500)
);

CREATE INDEX customer_plan_entitlement_overrides_resolution_idx
  ON public.customer_plan_entitlement_overrides (plan_key, feature_key, starts_at DESC, created_at DESC, id DESC)
  WHERE cancelled_at IS NULL;
CREATE INDEX customer_plan_entitlement_overrides_creator_idx
  ON public.customer_plan_entitlement_overrides (created_by_user_id, created_at DESC);

CREATE TABLE public.customer_plan_entitlement_audit_events (
  id uuid PRIMARY KEY,
  actor_user_id uuid NOT NULL,
  action_type text NOT NULL,
  plan_key text NOT NULL,
  feature_key text NOT NULL,
  override_id uuid,
  previous_value jsonb,
  next_value jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_plan_entitlement_audit_actor_fk FOREIGN KEY (actor_user_id)
    REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_audit_plan_fk FOREIGN KEY (plan_key)
    REFERENCES public.customer_plans (plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_audit_override_fk FOREIGN KEY (override_id)
    REFERENCES public.customer_plan_entitlement_overrides (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_entitlement_audit_action_check CHECK (action_type IN (
    'plan_entitlement.updated', 'override.created', 'override.updated', 'override.cancelled'
  )),
  CONSTRAINT customer_plan_entitlement_audit_feature_key_check CHECK (feature_key ~ '^[a-z][a-z0-9_]{1,79}$'),
  CONSTRAINT customer_plan_entitlement_audit_metadata_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX customer_plan_entitlement_audit_history_idx
  ON public.customer_plan_entitlement_audit_events (occurred_at DESC, id DESC);
CREATE INDEX customer_plan_entitlement_audit_feature_idx
  ON public.customer_plan_entitlement_audit_events (plan_key, feature_key, occurred_at DESC);

CREATE FUNCTION public.reject_customer_plan_entitlement_audit_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'customer plan entitlement audit events are immutable'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER customer_plan_entitlement_audit_immutable
  BEFORE UPDATE OR DELETE ON public.customer_plan_entitlement_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_customer_plan_entitlement_audit_mutation();
