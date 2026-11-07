CREATE TABLE user_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  secret_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT user_sessions_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT user_sessions_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX user_sessions_user_expires_at_idx ON user_sessions (user_id, expires_at);
CREATE INDEX user_sessions_expires_at_idx ON user_sessions (expires_at);

CREATE TABLE website_memberships (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_memberships_website_user_unique UNIQUE (website_id, user_id),
  CONSTRAINT website_memberships_role_check
    CHECK (role IN ('owner', 'editor', 'viewer')),
  CONSTRAINT website_memberships_website_fk
    FOREIGN KEY (website_id) REFERENCES websites (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT website_memberships_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE UNIQUE INDEX website_memberships_one_owner_per_website_idx
  ON website_memberships (website_id)
  WHERE role = 'owner';
CREATE INDEX website_memberships_user_id_idx ON website_memberships (user_id);
