-- Expand built-in template identity checks for the prepared Café collection.
-- Existing defaults, media, homepage selection, and customer assignments stay intact.
ALTER TABLE public.platform_template_defaults
  DROP CONSTRAINT platform_template_defaults_template_id_check,
  ADD CONSTRAINT platform_template_defaults_template_id_check CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb',
    'personal-portfolio','personal-brand','cafe-urban','cafe-heritage'
  ));

ALTER TABLE public.platform_template_media
  DROP CONSTRAINT platform_template_media_template_id_check,
  ADD CONSTRAINT platform_template_media_template_id_check CHECK (
    template_id IN (
      'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
      'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb',
      'personal-portfolio','personal-brand','cafe-urban','cafe-heritage'
    ) OR (
      template_id ~ '^generated-[a-z0-9]+(-[a-z0-9]+)*$'
      AND char_length(template_id) BETWEEN 12 AND 80
    )
  );

ALTER TABLE public.platform_homepage_settings
  DROP CONSTRAINT platform_homepage_settings_setting_value_check,
  ADD CONSTRAINT platform_homepage_settings_setting_value_check CHECK (setting_value IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'cafe-urban','cafe-heritage','butter-crumb'
  ));
