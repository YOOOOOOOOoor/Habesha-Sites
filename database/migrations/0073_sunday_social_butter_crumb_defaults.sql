ALTER TABLE public.platform_template_defaults
  DROP CONSTRAINT platform_template_defaults_template_id_check,
  ADD CONSTRAINT platform_template_defaults_template_id_check CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb'
  ));

ALTER TABLE public.platform_template_media
  DROP CONSTRAINT platform_template_media_template_id_check,
  ADD CONSTRAINT platform_template_media_template_id_check CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb'
  ));
