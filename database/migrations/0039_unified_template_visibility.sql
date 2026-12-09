-- One visibility source for registered built-in and generated café templates.
CREATE TABLE public.platform_template_visibility (
  template_id text PRIMARY KEY,
  is_visible boolean NOT NULL DEFAULT true,
  updated_by_admin_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT platform_template_visibility_id_format CHECK (template_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

INSERT INTO public.platform_template_visibility(template_id,is_visible)
VALUES
  ('modern-editorial',true),('premium-coffee',true),('minimal-cafe',true),
  ('artisan-roastery',true),('contemporary-bistro',true),('ethiopian-heritage',true);

INSERT INTO public.platform_template_visibility(template_id,is_visible)
SELECT template_id,is_visible FROM public.generated_cafe_templates
ON CONFLICT(template_id) DO UPDATE SET is_visible=EXCLUDED.is_visible;

DROP INDEX IF EXISTS public.generated_cafe_templates_visible_status_recent_idx;
ALTER TABLE public.generated_cafe_templates DROP COLUMN is_visible;

CREATE INDEX platform_template_visibility_visible_idx
  ON public.platform_template_visibility(is_visible,template_id);
COMMENT ON TABLE public.platform_template_visibility IS
  'Authoritative selection visibility for every registered template. Hiding affects new selections only.';

-- A generated homepage selection has no simultaneously active built-in ID.
ALTER TABLE public.platform_homepage_settings
  ALTER COLUMN setting_value DROP NOT NULL;
UPDATE public.platform_homepage_settings
  SET setting_value=NULL
  WHERE generated_template_id IS NOT NULL;
ALTER TABLE public.platform_homepage_settings
  ADD CONSTRAINT platform_homepage_demo_exactly_one_template CHECK (
    (setting_value IS NULL) <> (generated_template_id IS NULL)
  );
