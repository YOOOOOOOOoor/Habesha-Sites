-- Public website images may be hosted on Cloudinary instead of MEDIA_STORAGE (local/R2).
-- Existing rows and private files (payment receipts) are untouched: every new column is nullable or
-- defaults to the storage provider, and existing rows satisfy every new constraint as they are.
-- A Cloudinary row keeps a `<uuid>.<ext>` storage_key (its file name) and records where Cloudinary holds
-- the image; /media/:assetId redirects to Cloudinary's delivery URL for it.

-- Customer website images (and account library images). `provider` already exists ('local' for storage).
ALTER TABLE public.media_assets
  ADD COLUMN cloudinary_public_id text,
  ADD COLUMN cloudinary_version bigint,
  ADD COLUMN cloudinary_format text,
  ADD CONSTRAINT media_assets_cloudinary_location_check CHECK (
    (provider = 'cloudinary' AND cloudinary_public_id IS NOT NULL AND cloudinary_version > 0 AND cloudinary_format IN ('jpg','png','webp'))
    OR (provider <> 'cloudinary' AND cloudinary_public_id IS NULL AND cloudinary_version IS NULL AND cloudinary_format IS NULL)
  ),
  ADD CONSTRAINT media_assets_cloudinary_public_id_check CHECK (
    cloudinary_public_id IS NULL OR cloudinary_public_id ~ '^([a-z0-9-]+/)?customers/[0-9a-z-]+/(websites/[0-9a-f-]{36}|library)/[0-9a-f-]{36}$'
  );
CREATE UNIQUE INDEX media_assets_cloudinary_public_id_unique
  ON public.media_assets(cloudinary_public_id) WHERE cloudinary_public_id IS NOT NULL;

-- Template default images (built-in and generated templates).
ALTER TABLE public.platform_template_media
  ADD COLUMN provider text NOT NULL DEFAULT 'storage',
  ADD COLUMN cloudinary_public_id text,
  ADD COLUMN cloudinary_version bigint,
  ADD COLUMN cloudinary_format text,
  ADD CONSTRAINT platform_template_media_provider_check CHECK (provider IN ('storage','cloudinary')),
  ADD CONSTRAINT platform_template_media_cloudinary_location_check CHECK (
    (provider = 'cloudinary' AND cloudinary_public_id IS NOT NULL AND cloudinary_version > 0 AND cloudinary_format IN ('jpg','png','webp'))
    OR (provider = 'storage' AND cloudinary_public_id IS NULL AND cloudinary_version IS NULL AND cloudinary_format IS NULL)
  ),
  ADD CONSTRAINT platform_template_media_cloudinary_public_id_check CHECK (
    cloudinary_public_id IS NULL OR cloudinary_public_id ~ '^([a-z0-9-]+/)?platform/templates/[a-z0-9-]+/[0-9a-f-]{36}$'
  );
CREATE UNIQUE INDEX platform_template_media_cloudinary_public_id_unique
  ON public.platform_template_media(cloudinary_public_id) WHERE cloudinary_public_id IS NOT NULL;

-- Home page editor images.
ALTER TABLE public.platform_homepage_media
  ADD COLUMN provider text NOT NULL DEFAULT 'storage',
  ADD COLUMN cloudinary_public_id text,
  ADD COLUMN cloudinary_version bigint,
  ADD COLUMN cloudinary_format text,
  ADD CONSTRAINT platform_homepage_media_provider_check CHECK (provider IN ('storage','cloudinary')),
  ADD CONSTRAINT platform_homepage_media_cloudinary_location_check CHECK (
    (provider = 'cloudinary' AND cloudinary_public_id IS NOT NULL AND cloudinary_version > 0 AND cloudinary_format IN ('jpg','png','webp'))
    OR (provider = 'storage' AND cloudinary_public_id IS NULL AND cloudinary_version IS NULL AND cloudinary_format IS NULL)
  ),
  ADD CONSTRAINT platform_homepage_media_cloudinary_public_id_check CHECK (
    cloudinary_public_id IS NULL OR cloudinary_public_id ~ '^([a-z0-9-]+/)?platform/homepage/[0-9a-f-]{36}$'
  );
CREATE UNIQUE INDEX platform_homepage_media_cloudinary_public_id_unique
  ON public.platform_homepage_media(cloudinary_public_id) WHERE cloudinary_public_id IS NOT NULL;

-- WebP for the platform image tables. These replace the original JPEG/PNG checks with wider ones under the
-- same names; every value the old checks allowed is still allowed, so no existing row is affected.
ALTER TABLE public.platform_template_media
  DROP CONSTRAINT platform_template_media_media_type_check,
  ADD CONSTRAINT platform_template_media_media_type_check CHECK (media_type IN ('image/jpeg','image/png','image/webp')),
  DROP CONSTRAINT platform_template_media_storage_key_check,
  ADD CONSTRAINT platform_template_media_storage_key_check
    CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$');
ALTER TABLE public.platform_homepage_media
  DROP CONSTRAINT platform_homepage_media_media_type_check,
  ADD CONSTRAINT platform_homepage_media_media_type_check CHECK (media_type IN ('image/jpeg','image/png','image/webp')),
  DROP CONSTRAINT platform_homepage_media_storage_key_check,
  ADD CONSTRAINT platform_homepage_media_storage_key_check
    CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$');

COMMENT ON COLUMN public.media_assets.cloudinary_public_id IS 'Cloudinary public_id chosen by the server (customers/<owner>/websites/<website>/<asset>); NULL for storage-hosted images.';
COMMENT ON COLUMN public.platform_template_media.provider IS 'storage (MEDIA_STORAGE, read by storage_key) or cloudinary (served by redirect to the Cloudinary delivery URL).';
COMMENT ON COLUMN public.platform_homepage_media.provider IS 'storage (MEDIA_STORAGE, read by storage_key) or cloudinary (served by redirect to the Cloudinary delivery URL).';
