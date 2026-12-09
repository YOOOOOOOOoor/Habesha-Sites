-- Customer emails are normalized by the API. Enforce that invariant even when
-- older administrator rows contain mixed case or surrounding whitespace.
CREATE UNIQUE INDEX users_email_normalized_unique_idx
  ON public.users (lower(btrim(email)));
