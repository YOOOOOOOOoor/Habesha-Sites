ALTER TABLE public.generated_cafe_templates
  ADD COLUMN category text NOT NULL DEFAULT 'cafe-bakery'
  CHECK (category IN ('restaurant', 'cafe-bakery', 'personal', 'furniture-interior', 'business-services'));

GRANT SELECT (category) ON public.generated_cafe_templates TO habesha_sites_app;
GRANT UPDATE (category) ON public.generated_cafe_templates TO habesha_sites_app;
