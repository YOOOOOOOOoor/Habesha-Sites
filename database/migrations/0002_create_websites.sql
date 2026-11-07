CREATE TABLE websites (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active',
  expires_at timestamptz,
  created_by_user_id uuid NOT NULL,
  published_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT websites_slug_format_check
    CHECK (char_length(slug) BETWEEN 1 AND 63 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT websites_status_check
    CHECK (status IN ('active', 'suspended')),
  CONSTRAINT websites_created_by_user_fk
    FOREIGN KEY (created_by_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX websites_created_by_user_id_idx ON websites (created_by_user_id);
CREATE INDEX websites_status_expires_at_idx ON websites (status, expires_at);
CREATE INDEX websites_created_at_idx ON websites (created_at);
