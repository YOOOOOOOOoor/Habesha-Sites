CREATE TABLE media_assets (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  provider text NOT NULL,
  storage_key text NOT NULL,
  media_type text NOT NULL,
  width integer,
  height integer,
  size_bytes bigint NOT NULL,
  original_filename text,
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_assets_provider_storage_key_unique UNIQUE (provider, storage_key),
  CONSTRAINT media_assets_website_id_id_unique UNIQUE (website_id, id),
  CONSTRAINT media_assets_size_check CHECK (size_bytes > 0),
  CONSTRAINT media_assets_dimensions_check
    CHECK ((width IS NULL OR width > 0) AND (height IS NULL OR height > 0)),
  CONSTRAINT media_assets_type_check
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')),
  CONSTRAINT media_assets_website_fk
    FOREIGN KEY (website_id) REFERENCES websites (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT media_assets_created_by_user_fk
    FOREIGN KEY (created_by_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX media_assets_created_by_user_id_idx ON media_assets (created_by_user_id);
