-- Server-side memory of the customer's guided tours, so a tour finished or skipped on one device does not
-- start again on another. Additive only: one new table, no existing row or column is changed.
-- One row per customer per guide; the row is written when the customer finishes or skips the guide and
-- updated when they take it again from the editor's help button.

CREATE TABLE public.customer_guide_progress (
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  guide_key text NOT NULL CHECK (guide_key IN ('editor_tour')),
  outcome text NOT NULL CHECK (outcome IN ('completed', 'skipped')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_guide_progress_pkey PRIMARY KEY (customer_id, guide_key)
);

COMMENT ON TABLE public.customer_guide_progress IS
  'Guided tours a customer has finished or skipped (one row per customer and guide), shared across their devices.';
