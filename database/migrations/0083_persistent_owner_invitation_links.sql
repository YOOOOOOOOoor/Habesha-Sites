ALTER TABLE public.website_owner_invitations
  ADD COLUMN token_ciphertext bytea,
  ADD COLUMN token_iv bytea,
  ADD COLUMN token_auth_tag bytea,
  ADD CONSTRAINT website_owner_invitation_token_encryption_check CHECK (
    (token_ciphertext IS NULL AND token_iv IS NULL AND token_auth_tag IS NULL)
    OR (token_ciphertext IS NOT NULL AND octet_length(token_ciphertext)=43
      AND token_iv IS NOT NULL AND octet_length(token_iv)=12
      AND token_auth_tag IS NOT NULL AND octet_length(token_auth_tag)=16)
  );

COMMENT ON COLUMN public.website_owner_invitations.token_ciphertext IS 'AES-256-GCM encrypted token; raw invitation tokens are never stored.';
COMMENT ON COLUMN public.website_owner_invitations.token_iv IS 'AES-256-GCM initialization vector for the encrypted invitation token.';
COMMENT ON COLUMN public.website_owner_invitations.token_auth_tag IS 'AES-256-GCM authentication tag for the encrypted invitation token.';
