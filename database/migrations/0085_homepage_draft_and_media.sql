-- Home page editor: a server-side draft of the marketing homepage, publish tracking, and an image library.
-- `homepage_content` stays the published homepage that the public site and other code read.
ALTER TABLE public.platform_homepage_settings
  ADD COLUMN homepage_draft_content jsonb,
  ADD COLUMN homepage_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN homepage_draft_updated_at timestamptz,
  ADD COLUMN homepage_draft_updated_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE SET NULL,
  ADD COLUMN homepage_published_at timestamptz,
  ADD COLUMN homepage_published_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE SET NULL,
  ADD CONSTRAINT platform_homepage_draft_object CHECK (homepage_draft_content IS NULL OR jsonb_typeof(homepage_draft_content) = 'object'),
  ADD CONSTRAINT platform_homepage_revision_nonnegative CHECK (homepage_revision >= 0),
  ADD CONSTRAINT platform_homepage_draft_tracking CHECK (homepage_draft_content IS NULL OR homepage_draft_updated_at IS NOT NULL);

COMMENT ON COLUMN public.platform_homepage_settings.homepage_draft_content IS 'Unpublished homepage edits from the Home page editor; NULL when the draft equals the published homepage.';
COMMENT ON COLUMN public.platform_homepage_settings.homepage_revision IS 'Optimistic concurrency counter: increases on every draft save, publish and discard.';

CREATE TABLE public.platform_homepage_media (
  id uuid PRIMARY KEY,
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png)$'),
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
  original_filename text NOT NULL CHECK (length(btrim(original_filename)) BETWEEN 1 AND 200),
  width integer NOT NULL CHECK (width > 0 AND width <= 6000),
  height integer NOT NULL CHECK (height > 0 AND height <= 6000),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  created_by_admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX platform_homepage_media_created_idx ON public.platform_homepage_media(created_at DESC, id);
COMMENT ON TABLE public.platform_homepage_media IS 'Images uploaded in the Home page editor. Served publicly only while the published homepage uses them.';
