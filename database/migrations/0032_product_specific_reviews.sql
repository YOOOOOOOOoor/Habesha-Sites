ALTER TABLE public.website_reviews
  ADD COLUMN product_id uuid,
  ADD COLUMN menu_category_id text,
  ADD COLUMN menu_item_id text,
  ADD COLUMN item_name text;

ALTER TABLE public.website_reviews
  ADD CONSTRAINT website_reviews_product_same_website_fk
  FOREIGN KEY (website_id, product_id)
  REFERENCES public.website_products (website_id, id)
  ON UPDATE RESTRICT
  ON DELETE CASCADE;

ALTER TABLE public.website_reviews
  ADD CONSTRAINT website_reviews_target_scope_check
  CHECK (
    (product_id IS NULL AND menu_category_id IS NULL AND menu_item_id IS NULL AND item_name IS NULL)
    OR (product_id IS NOT NULL AND menu_category_id IS NULL AND menu_item_id IS NULL AND item_name IS NULL)
    OR (product_id IS NULL AND menu_category_id IS NOT NULL AND menu_item_id IS NOT NULL AND item_name IS NOT NULL)
  );

ALTER TABLE public.website_reviews
  ADD CONSTRAINT website_reviews_menu_item_key_check
  CHECK (
    (menu_category_id IS NULL AND menu_item_id IS NULL)
    OR (char_length(btrim(menu_category_id)) BETWEEN 1 AND 120 AND char_length(btrim(menu_item_id)) BETWEEN 1 AND 120 AND char_length(btrim(item_name)) BETWEEN 1 AND 160)
  );

CREATE INDEX website_reviews_product_moderation_idx
  ON public.website_reviews (website_id, product_id, status, created_at DESC, id DESC)
  WHERE product_id IS NOT NULL;

CREATE INDEX website_reviews_product_public_idx
  ON public.website_reviews (website_id, product_id, created_at DESC, id DESC)
  WHERE product_id IS NOT NULL AND status = 'approved' AND visible = true;

CREATE INDEX website_reviews_general_public_idx
  ON public.website_reviews (website_id, created_at DESC, id DESC)
  WHERE product_id IS NULL AND menu_item_id IS NULL AND status = 'approved' AND visible = true;

CREATE INDEX website_reviews_menu_moderation_idx
  ON public.website_reviews (website_id, menu_category_id, menu_item_id, status, created_at DESC, id DESC)
  WHERE menu_item_id IS NOT NULL;

CREATE INDEX website_reviews_menu_public_idx
  ON public.website_reviews (website_id, menu_category_id, menu_item_id, created_at DESC, id DESC)
  WHERE menu_item_id IS NOT NULL AND status = 'approved' AND visible = true;
