-- Allow the E-commerce built-in template in platform defaults and media.
-- Existing template IDs, generated-media IDs, assignments, and saved records stay intact.
ALTER TABLE public.platform_template_defaults
  DROP CONSTRAINT platform_template_defaults_template_id_check,
  ADD CONSTRAINT platform_template_defaults_template_id_check CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
    'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb',
    'personal-portfolio','personal-brand','cafe-urban','cafe-heritage','ecommerce-brutalist'
  ));

ALTER TABLE public.platform_template_media
  DROP CONSTRAINT platform_template_media_template_id_check,
  ADD CONSTRAINT platform_template_media_template_id_check CHECK (
    template_id IN (
      'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage',
      'restaurant-heritage','restaurant-modern','sunday-social','butter-crumb',
      'personal-portfolio','personal-brand','cafe-urban','cafe-heritage','ecommerce-brutalist'
    ) OR (
      template_id ~ '^generated-[a-z0-9]+(-[a-z0-9]+)*$'
      AND char_length(template_id) BETWEEN 12 AND 80
    )
  );
