-- Customer images on Cloudinary move to folders without ids: sites/<key>/ for website images, where <key> is a
-- 32-character keyed hash chosen by the API, and one shared library/ folder for account library images (review
-- photos). Public image URLs then show neither customer account nor website ids, nor which websites share an owner.
-- Only the media_assets check is widened, under its original name: the earlier customers/<account>/... shape
-- stays valid, so every existing upload keeps working, and every existing row satisfies the new check.

ALTER TABLE public.media_assets
  DROP CONSTRAINT media_assets_cloudinary_public_id_check,
  ADD CONSTRAINT media_assets_cloudinary_public_id_check CHECK (
    cloudinary_public_id IS NULL OR cloudinary_public_id ~ '^([a-z0-9-]+/)?(customers/[0-9a-z-]+/(websites/[0-9a-f-]{36}|library)|sites/[0-9a-f]{32}|library)/[0-9a-f-]{36}$'
  );
