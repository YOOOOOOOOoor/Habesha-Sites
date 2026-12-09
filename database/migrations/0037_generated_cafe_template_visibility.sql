ALTER TABLE public.generated_cafe_templates
  ADD COLUMN is_visible boolean NOT NULL DEFAULT true;

CREATE INDEX generated_cafe_templates_visible_status_recent_idx
  ON public.generated_cafe_templates(is_visible, status, created_at DESC, template_id);

COMMENT ON COLUMN public.generated_cafe_templates.is_visible IS
  'Controls whether a generated template may be offered for selection; independent from lifecycle status.';
