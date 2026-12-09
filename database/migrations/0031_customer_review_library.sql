-- Customer-owned review library with website-specific selections.
-- Existing website media rows stay website-owned; account media uses a NULL website_id.
ALTER TABLE public.media_assets
  ALTER COLUMN website_id DROP NOT NULL,
  ADD COLUMN owner_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT media_assets_owner_or_website_check
    CHECK ((website_id IS NOT NULL AND owner_user_id IS NULL) OR (website_id IS NULL AND owner_user_id IS NOT NULL)),
  ADD CONSTRAINT media_assets_owner_id_unique UNIQUE (owner_user_id, id);

CREATE INDEX media_assets_owner_created_idx
  ON public.media_assets(owner_user_id, created_at DESC, id)
  WHERE owner_user_id IS NOT NULL;

CREATE TABLE public.customer_review_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  customer_name text NOT NULL CHECK (length(btrim(customer_name)) BETWEEN 1 AND 100),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  photo_asset_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_review_library_owner_id_unique UNIQUE (owner_user_id, id),
  CONSTRAINT customer_review_library_photo_owner_fk
    FOREIGN KEY (owner_user_id, photo_asset_id)
    REFERENCES public.media_assets(owner_user_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX customer_review_library_owner_recent_idx
  ON public.customer_review_library(owner_user_id, created_at DESC, id);

CREATE TABLE public.website_customer_review_selections (
  website_id uuid NOT NULL,
  owner_user_id uuid NOT NULL,
  review_id uuid NOT NULL,
  display_order integer NOT NULL CHECK (display_order >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (website_id, review_id),
  CONSTRAINT website_customer_review_order_unique UNIQUE (website_id, display_order),
  CONSTRAINT website_customer_review_owner_fk
    FOREIGN KEY (owner_user_id, review_id)
    REFERENCES public.customer_review_library(owner_user_id, id)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT website_customer_review_membership_fk
    FOREIGN KEY (website_id, owner_user_id)
    REFERENCES public.website_memberships(website_id, user_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX website_customer_review_library_idx
  ON public.website_customer_review_selections(owner_user_id, review_id, website_id);
