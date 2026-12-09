CREATE TABLE public.website_publication_approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id),
  submitted_by_user_id uuid NOT NULL REFERENCES public.users(id),
  draft_revision integer NOT NULL CHECK (draft_revision > 0),
  base_published_version_id uuid,
  template_key text NOT NULL,
  template_revision text NOT NULL,
  content_snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_by_user_id uuid REFERENCES public.users(id),
  reviewed_at timestamptz,
  rejection_reason text CHECK (rejection_reason IS NULL OR length(trim(rejection_reason)) BETWEEN 1 AND 500),
  published_version_id uuid,
  CONSTRAINT website_publication_base_version_same_website_fk
    FOREIGN KEY (website_id, base_published_version_id)
    REFERENCES public.website_versions(website_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT website_publication_published_version_same_website_fk
    FOREIGN KEY (website_id, published_version_id)
    REFERENCES public.website_versions(website_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK ((status='pending' AND reviewed_by_user_id IS NULL AND reviewed_at IS NULL AND rejection_reason IS NULL AND published_version_id IS NULL)
      OR (status='approved' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NULL AND published_version_id IS NOT NULL)
      OR (status='rejected' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NOT NULL AND published_version_id IS NULL))
);
CREATE UNIQUE INDEX website_publication_one_pending ON public.website_publication_approval_requests(website_id) WHERE status='pending';
CREATE INDEX website_publication_approval_queue ON public.website_publication_approval_requests(status, submitted_at DESC, id DESC);
CREATE TABLE public.website_publication_approval_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.website_publication_approval_requests(id),
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  action text NOT NULL CHECK (action IN ('submitted','approved','rejected')),
  reason text CHECK (reason IS NULL OR length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX website_publication_approval_audit_recent ON public.website_publication_approval_audit_events(occurred_at DESC, id DESC);
CREATE FUNCTION public.reject_publication_snapshot_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.website_id IS DISTINCT FROM NEW.website_id OR OLD.submitted_by_user_id IS DISTINCT FROM NEW.submitted_by_user_id
    OR OLD.draft_revision IS DISTINCT FROM NEW.draft_revision OR OLD.base_published_version_id IS DISTINCT FROM NEW.base_published_version_id
    OR OLD.template_key IS DISTINCT FROM NEW.template_key OR OLD.template_revision IS DISTINCT FROM NEW.template_revision
    OR OLD.content_snapshot IS DISTINCT FROM NEW.content_snapshot OR OLD.submitted_at IS DISTINCT FROM NEW.submitted_at THEN
    RAISE EXCEPTION 'publication approval snapshots are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER website_publication_snapshot_immutable BEFORE UPDATE ON public.website_publication_approval_requests FOR EACH ROW EXECUTE FUNCTION public.reject_publication_snapshot_mutation();
CREATE TRIGGER website_publication_audit_immutable BEFORE UPDATE OR DELETE ON public.website_publication_approval_audit_events FOR EACH ROW EXECUTE FUNCTION public.reject_payment_audit_mutation();
