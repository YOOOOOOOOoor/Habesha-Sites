CREATE TABLE public.generated_cafe_templates (
  template_id text PRIMARY KEY
    CHECK (template_id ~ '^generated-[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(template_id) BETWEEN 12 AND 80),
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 100),
  description text NOT NULL CHECK (char_length(trim(description)) BETWEEN 1 AND 500),
  design_config jsonb NOT NULL CHECK (jsonb_typeof(design_config) = 'object'),
  config_schema_version smallint NOT NULL CHECK (config_schema_version = 1),
  supported_template_id text NOT NULL DEFAULT 'cafe' CHECK (supported_template_id = 'cafe'),
  supported_template_version text NOT NULL DEFAULT '3' CHECK (supported_template_version = '3'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  generation_metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(generation_metadata) = 'object'),
  created_by_admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX generated_cafe_templates_status_recent_idx
  ON public.generated_cafe_templates(status, created_at DESC, template_id);

COMMENT ON TABLE public.generated_cafe_templates IS
  'Validated declarative cafe template configurations. Never store or execute generated source code here.';
