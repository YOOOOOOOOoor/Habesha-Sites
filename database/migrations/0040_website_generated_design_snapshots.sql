ALTER TABLE public.website_drafts
  ADD COLUMN generated_design_config jsonb;

ALTER TABLE public.website_versions
  ADD COLUMN generated_design_config jsonb;

ALTER TABLE public.website_publication_approval_requests
  ADD COLUMN generated_design_config jsonb;

ALTER TABLE public.website_drafts
  ADD CONSTRAINT website_drafts_generated_design_config_object_check
  CHECK (generated_design_config IS NULL OR jsonb_typeof(generated_design_config) = 'object');

ALTER TABLE public.website_versions
  ADD CONSTRAINT website_versions_generated_design_config_object_check
  CHECK (generated_design_config IS NULL OR jsonb_typeof(generated_design_config) = 'object');

ALTER TABLE public.website_publication_approval_requests
  ADD CONSTRAINT website_publication_generated_design_config_object_check
  CHECK (generated_design_config IS NULL OR jsonb_typeof(generated_design_config) = 'object');
