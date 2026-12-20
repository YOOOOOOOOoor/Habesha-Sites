-- The creation wizard's walkthrough keeps its place in the same guide-progress table as the editor tour,
-- so a customer who reloads or comes back later continues from the step they were on.
-- Widening only: a second guide key, a 'hidden' outcome (the customer closed the walkthrough but can bring
-- it back), a nullable current step, and outcome may be empty while the walkthrough is in progress.
-- Existing editor-tour rows are valid unchanged.

ALTER TABLE public.customer_guide_progress
  DROP CONSTRAINT customer_guide_progress_guide_key_check,
  ADD CONSTRAINT customer_guide_progress_guide_key_check CHECK (guide_key IN ('editor_tour', 'wizard_guide'));

ALTER TABLE public.customer_guide_progress
  DROP CONSTRAINT customer_guide_progress_outcome_check,
  ADD CONSTRAINT customer_guide_progress_outcome_check CHECK (outcome IN ('completed', 'skipped', 'hidden'));

ALTER TABLE public.customer_guide_progress ALTER COLUMN outcome DROP NOT NULL;

ALTER TABLE public.customer_guide_progress
  ADD COLUMN step text CHECK (step IS NULL OR step ~ '^[a-z][a-z-]{0,39}$');

COMMENT ON COLUMN public.customer_guide_progress.step IS
  'The walkthrough step the customer is on (for guides that resume), or NULL.';
