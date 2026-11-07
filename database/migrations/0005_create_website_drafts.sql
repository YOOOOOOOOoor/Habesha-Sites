CREATE TABLE website_drafts (
  website_id uuid PRIMARY KEY,
  template_key text NOT NULL,
  template_revision text NOT NULL,
  content jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  updated_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_drafts_revision_check CHECK (revision > 0),
  CONSTRAINT website_drafts_content_object_check CHECK (jsonb_typeof(content) = 'object'),
  CONSTRAINT website_drafts_website_fk
    FOREIGN KEY (website_id) REFERENCES websites (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT website_drafts_updated_by_user_fk
    FOREIGN KEY (updated_by_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX website_drafts_updated_by_user_id_idx ON website_drafts (updated_by_user_id);
