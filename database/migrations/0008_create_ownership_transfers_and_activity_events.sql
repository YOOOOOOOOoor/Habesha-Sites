CREATE TABLE ownership_transfers (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  from_user_id uuid,
  to_user_id uuid NOT NULL,
  initiated_by_user_id uuid NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT ownership_transfers_from_to_check
    CHECK (from_user_id IS NULL OR from_user_id <> to_user_id),
  CONSTRAINT ownership_transfers_metadata_object_check
    CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT ownership_transfers_website_fk
    FOREIGN KEY (website_id) REFERENCES websites (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ownership_transfers_from_user_fk
    FOREIGN KEY (from_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ownership_transfers_to_user_fk
    FOREIGN KEY (to_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ownership_transfers_initiated_by_user_fk
    FOREIGN KEY (initiated_by_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX ownership_transfers_website_completed_at_idx
  ON ownership_transfers (website_id, completed_at DESC);
CREATE INDEX ownership_transfers_from_user_id_idx ON ownership_transfers (from_user_id);
CREATE INDEX ownership_transfers_to_user_id_idx ON ownership_transfers (to_user_id);
CREATE INDEX ownership_transfers_initiated_by_user_id_idx ON ownership_transfers (initiated_by_user_id);

CREATE TABLE activity_events (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  actor_user_id uuid,
  action_type text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_events_metadata_object_check
    CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT activity_events_website_fk
    FOREIGN KEY (website_id) REFERENCES websites (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT activity_events_actor_user_fk
    FOREIGN KEY (actor_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX activity_events_website_occurred_at_idx
  ON activity_events (website_id, occurred_at DESC);
CREATE INDEX activity_events_actor_occurred_at_idx
  ON activity_events (actor_user_id, occurred_at DESC);
