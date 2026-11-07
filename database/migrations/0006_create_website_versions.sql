CREATE TABLE website_versions (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  version_number integer NOT NULL,
  template_key text NOT NULL,
  template_revision text NOT NULL,
  content_snapshot jsonb NOT NULL,
  published_by_user_id uuid NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  source_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT website_versions_website_id_id_unique UNIQUE (website_id, id),
  CONSTRAINT website_versions_website_number_unique UNIQUE (website_id, version_number),
  CONSTRAINT website_versions_number_check CHECK (version_number > 0),
  CONSTRAINT website_versions_snapshot_object_check
    CHECK (jsonb_typeof(content_snapshot) = 'object'),
  CONSTRAINT website_versions_website_fk
    FOREIGN KEY (website_id) REFERENCES websites (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT website_versions_published_by_user_fk
    FOREIGN KEY (published_by_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT website_versions_source_version_fk
    FOREIGN KEY (website_id, source_version_id)
    REFERENCES website_versions (website_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX website_versions_website_published_at_idx
  ON website_versions (website_id, published_at DESC);
CREATE INDEX website_versions_published_by_user_id_idx
  ON website_versions (published_by_user_id);
CREATE INDEX website_versions_source_version_idx
  ON website_versions (website_id, source_version_id);

CREATE FUNCTION reject_website_version_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'website_versions rows are immutable'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER website_versions_immutable
  BEFORE UPDATE OR DELETE ON website_versions
  FOR EACH ROW EXECUTE FUNCTION reject_website_version_mutation();
