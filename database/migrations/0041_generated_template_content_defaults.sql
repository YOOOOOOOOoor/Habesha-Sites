ALTER TABLE public.generated_cafe_templates
  ADD COLUMN content_config jsonb,
  ADD COLUMN content_revision bigint NOT NULL DEFAULT 1
    CHECK (content_revision > 0),
  ADD CONSTRAINT generated_cafe_templates_content_config_object_check
    CHECK (content_config IS NULL OR jsonb_typeof(content_config) = 'object');

ALTER TABLE public.platform_template_media
  DROP CONSTRAINT platform_template_media_template_id_check,
  ADD CONSTRAINT platform_template_media_template_id_check
    CHECK (
      template_id IN (
        'modern-editorial','premium-coffee','minimal-cafe',
        'artisan-roastery','contemporary-bistro','ethiopian-heritage'
      ) OR (
        template_id ~ '^generated-[a-z0-9]+(-[a-z0-9]+)*$'
        AND char_length(template_id) BETWEEN 12 AND 80
      )
    );

COMMENT ON COLUMN public.generated_cafe_templates.content_config IS
  'Optional café v3 content defaults edited separately from the generated visual design configuration.';
