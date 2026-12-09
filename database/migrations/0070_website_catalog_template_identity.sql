-- Store catalog identity independently from content compatibility and design configuration.
-- Existing rows remain NULL; this migration deliberately performs no backfill.
ALTER TABLE public.website_drafts
  ADD COLUMN catalog_template_id text;

ALTER TABLE public.website_versions
  ADD COLUMN catalog_template_id text;

ALTER TABLE public.website_publication_approval_requests
  ADD COLUMN catalog_template_id text;

-- Keep approval candidate snapshots immutable while allowing the review workflow
-- to update status, reviewer metadata, rejection reason, and published version ID.
CREATE OR REPLACE FUNCTION public.reject_publication_snapshot_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.website_id IS DISTINCT FROM NEW.website_id OR OLD.submitted_by_user_id IS DISTINCT FROM NEW.submitted_by_user_id
    OR OLD.draft_revision IS DISTINCT FROM NEW.draft_revision OR OLD.base_published_version_id IS DISTINCT FROM NEW.base_published_version_id
    OR OLD.template_key IS DISTINCT FROM NEW.template_key OR OLD.template_revision IS DISTINCT FROM NEW.template_revision
    OR OLD.content_snapshot IS DISTINCT FROM NEW.content_snapshot OR OLD.submitted_at IS DISTINCT FROM NEW.submitted_at
    OR OLD.catalog_template_id IS DISTINCT FROM NEW.catalog_template_id
    OR OLD.generated_design_config IS DISTINCT FROM NEW.generated_design_config THEN
    RAISE EXCEPTION 'publication approval snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;

-- Rollback guidance: This migration is forward-only. If application rollback is
-- needed, roll back application code and retain these nullable columns/function.
-- Dropping the columns after catalog IDs are written would lose assignments. Any
-- schema reversal requires a separately reviewed migration and must only occur
-- after confirming that no catalog IDs have been stored.
