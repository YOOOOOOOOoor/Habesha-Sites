CREATE TABLE public.auth_login_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_key text NOT NULL,
  source_key text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT auth_login_attempts_account_key_check CHECK (account_key ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_login_attempts_source_key_check CHECK (source_key ~ '^[0-9a-f]{64}$')
);

CREATE INDEX auth_login_attempts_source_time_idx
  ON public.auth_login_attempts (source_key, attempted_at);
CREATE INDEX auth_login_attempts_account_source_time_idx
  ON public.auth_login_attempts (account_key, source_key, attempted_at);
CREATE INDEX auth_login_attempts_time_idx
  ON public.auth_login_attempts (attempted_at);
