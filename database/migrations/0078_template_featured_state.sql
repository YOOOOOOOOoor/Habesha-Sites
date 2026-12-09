-- Featured is independent from visibility and lifecycle status. Existing templates
-- remain unfeatured until an administrator explicitly selects them.
ALTER TABLE public.platform_template_visibility
  ADD COLUMN is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN featured_at timestamptz;

-- Preserve the homepage's existing explicit hero preview selection.
INSERT INTO public.platform_template_visibility(template_id,is_featured,featured_at)
VALUES ('restaurant-heritage',true,clock_timestamp()),('restaurant-modern',true,clock_timestamp()-interval '1 second'),('modern-editorial',true,clock_timestamp()-interval '2 seconds')
ON CONFLICT(template_id) DO UPDATE SET is_featured=true,featured_at=COALESCE(public.platform_template_visibility.featured_at,EXCLUDED.featured_at);

ALTER TABLE public.platform_template_visibility
  ADD CONSTRAINT platform_template_visibility_featured_timestamp_consistency
  CHECK (is_featured = (featured_at IS NOT NULL));

COMMENT ON COLUMN public.platform_template_visibility.is_featured IS
  'Administrator selection for public homepage hero previews; visibility and archive eligibility are evaluated separately.';
