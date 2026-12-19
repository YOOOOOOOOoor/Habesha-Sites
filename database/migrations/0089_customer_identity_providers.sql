-- Sign-in identities from external providers (Google) linked to customer accounts.
-- Additive only: one new table, no existing row or column is changed. A customer may link one identity
-- per provider; a provider identity (its stable subject) belongs to exactly one customer.
-- Customers created through Google sign-in keep an unusable random password hash in public.users and can
-- set a real password later through the existing password reset flow.

CREATE TABLE public.customer_identity_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google')),
  provider_subject text NOT NULL CHECK (length(provider_subject) BETWEEN 1 AND 255),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_sign_in_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_identity_providers_subject_unique UNIQUE (provider, provider_subject),
  CONSTRAINT customer_identity_providers_customer_provider_unique UNIQUE (customer_id, provider)
);

COMMENT ON TABLE public.customer_identity_providers IS
  'External sign-in identities (Google) linked to customer accounts; the provider subject is unique per provider.';
