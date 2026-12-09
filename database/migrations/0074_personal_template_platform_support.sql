-- Prepare platform template defaults and media storage for Personal content.
-- Existing rows, customer assignments, saved website content, and uploaded media
-- are preserved; this migration changes only the two template ID constraints.
ALTER TABLE public.platform_template_defaults
  DROP CONSTRAINT platform_template_defaults_template_id_check,
  ADD CONSTRAINT platform_template_defaults_template_id_check CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb',
    'personal-portfolio','personal-brand'
  ));

ALTER TABLE public.platform_template_media
  DROP CONSTRAINT platform_template_media_template_id_check,
  ADD CONSTRAINT platform_template_media_template_id_check CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb',
    'personal-portfolio','personal-brand'
  ));
