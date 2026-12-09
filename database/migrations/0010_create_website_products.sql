CREATE TABLE website_product_categories (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  name text NOT NULL,
  slug text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_product_categories_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT website_product_categories_slug_check CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT website_product_categories_order_check CHECK (sort_order >= 0),
  CONSTRAINT website_product_categories_website_id_id_unique UNIQUE (website_id, id),
  CONSTRAINT website_product_categories_website_slug_unique UNIQUE (website_id, slug),
  CONSTRAINT website_product_categories_website_fk FOREIGN KEY (website_id) REFERENCES websites (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE website_products (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  category_id uuid,
  slug text NOT NULL,
  name text NOT NULL,
  short_description text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  price numeric(12,2) NOT NULL,
  sale_price numeric(12,2),
  images jsonb NOT NULL DEFAULT '[]'::jsonb,
  colors jsonb NOT NULL DEFAULT '[]'::jsonb,
  variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  specifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  availability text NOT NULL DEFAULT 'available',
  featured boolean NOT NULL DEFAULT false,
  publication_status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_products_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  CONSTRAINT website_products_slug_check CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT website_products_price_check CHECK (price >= 0 AND (sale_price IS NULL OR (sale_price >= 0 AND sale_price < price))),
  CONSTRAINT website_products_json_check CHECK (jsonb_typeof(images) = 'array' AND jsonb_typeof(colors) = 'array' AND jsonb_typeof(variants) = 'array' AND jsonb_typeof(specifications) = 'array'),
  CONSTRAINT website_products_availability_check CHECK (availability IN ('available', 'unavailable', 'preorder')),
  CONSTRAINT website_products_publication_status_check CHECK (publication_status IN ('draft', 'published')),
  CONSTRAINT website_products_website_id_id_unique UNIQUE (website_id, id),
  CONSTRAINT website_products_website_slug_unique UNIQUE (website_id, slug),
  CONSTRAINT website_products_website_fk FOREIGN KEY (website_id) REFERENCES websites (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT website_products_category_fk FOREIGN KEY (website_id, category_id) REFERENCES website_product_categories (website_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX website_product_categories_order_idx ON website_product_categories (website_id, sort_order, id);
CREATE INDEX website_products_catalog_idx ON website_products (website_id, publication_status, featured DESC, created_at DESC, id);
CREATE INDEX website_products_category_idx ON website_products (website_id, category_id, publication_status);
