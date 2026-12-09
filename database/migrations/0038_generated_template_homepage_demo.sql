ALTER TABLE public.platform_homepage_settings
  ADD COLUMN generated_template_id text
    REFERENCES public.generated_cafe_templates(template_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE INDEX platform_homepage_generated_demo_template_idx
  ON public.platform_homepage_settings(generated_template_id)
  WHERE generated_template_id IS NOT NULL;
