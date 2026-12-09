CREATE TABLE public.website_analytics_events (
  id bigserial PRIMARY KEY,
  website_id uuid NOT NULL REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  visitor_hash char(64) NOT NULL CHECK (visitor_hash ~ '^[0-9a-f]{64}$'),
  session_hash char(64) NOT NULL CHECK (session_hash ~ '^[0-9a-f]{64}$'),
  page_path text NOT NULL CHECK (page_path ~ '^/(|menu|products|menu/item|page|products/[a-z0-9]+(-[a-z0-9]+)*|page/[a-z0-9]+(-[a-z0-9]+)*)$'),
  source_category text NOT NULL CHECK (source_category IN ('direct','search','social','referral')),
  device_category text NOT NULL CHECK (device_category IN ('desktop','mobile','tablet','unknown')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX website_analytics_reporting_idx ON public.website_analytics_events(website_id, occurred_at DESC);
CREATE INDEX website_analytics_retention_idx ON public.website_analytics_events(occurred_at);
CREATE TABLE public.website_analytics_retention_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton = true),
  last_cleaned_at timestamptz NOT NULL
);
CREATE INDEX website_analytics_visitor_idx ON public.website_analytics_events(website_id, visitor_hash, occurred_at DESC);
CREATE INDEX website_analytics_session_idx ON public.website_analytics_events(website_id, session_hash, occurred_at DESC);
CREATE TABLE public.engagement_operation_limits (
  source_hash char(64) NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  operation text NOT NULL CHECK (operation IN ('analytics_track','review_submit','support_create','support_reply')),
  window_started_at timestamptz NOT NULL,
  attempt_count integer NOT NULL CHECK (attempt_count > 0),
  PRIMARY KEY(source_hash, operation)
);
CREATE INDEX engagement_operation_limits_window_idx ON public.engagement_operation_limits(window_started_at);

CREATE TABLE public.website_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  display_name text CHECK (display_name IS NULL OR length(btrim(display_name)) BETWEEN 1 AND 80),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 10 AND 3000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','hidden')),
  visible boolean NOT NULL DEFAULT true,
  moderated_by_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  moderated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    (status = 'pending' AND moderated_at IS NULL AND moderated_by_user_id IS NULL AND visible = true)
    OR (status = 'approved' AND moderated_at IS NOT NULL AND moderated_by_user_id IS NOT NULL)
    OR (status IN ('rejected','hidden') AND moderated_at IS NOT NULL AND moderated_by_user_id IS NOT NULL AND visible = false)
  )
);
CREATE INDEX website_reviews_moderation_idx ON public.website_reviews(website_id, status, created_at DESC, id DESC);
CREATE INDEX website_reviews_public_idx ON public.website_reviews(website_id, created_at DESC, id DESC) WHERE status = 'approved' AND visible = true;
