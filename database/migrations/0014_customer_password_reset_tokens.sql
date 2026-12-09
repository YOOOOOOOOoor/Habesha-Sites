CREATE TABLE public.customer_password_reset_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT customer_password_reset_tokens_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT customer_password_reset_tokens_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT customer_password_reset_tokens_user_fk FOREIGN KEY (user_id)
    REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX customer_password_reset_tokens_user_created_idx
  ON public.customer_password_reset_tokens (user_id, created_at DESC);
CREATE INDEX customer_password_reset_tokens_expiry_idx
  ON public.customer_password_reset_tokens (expires_at)
  WHERE used_at IS NULL;
