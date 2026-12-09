-- Keep the one-way token hash used for activation validation. These nullable
-- fields let authorized administrators recover newly issued links; old links
-- cannot be reconstructed and remain replaceable through the existing flow.
ALTER TABLE public.customer_activation_tokens
  ADD COLUMN token_ciphertext bytea,
  ADD COLUMN token_iv bytea,
  ADD COLUMN token_auth_tag bytea,
  ADD CONSTRAINT customer_activation_tokens_encryption_fields_check
    CHECK (
      (token_ciphertext IS NULL AND token_iv IS NULL AND token_auth_tag IS NULL)
      OR (token_ciphertext IS NOT NULL AND token_iv IS NOT NULL AND octet_length(token_iv)=12
          AND token_auth_tag IS NOT NULL AND octet_length(token_auth_tag)=16)
    );
