-- ==========================================
-- PASSWORD RESET TOKENS: core.password_reset_tokens
-- Forgot-password flow: Supabase's own hosted reset email was tested live
-- against this project's real Supabase instance (POST /auth/v1/recover,
-- 200 response) and confirmed NOT delivering -- a real mailinator inbox
-- checked twice received nothing. Same reason signup already bypasses
-- Supabase's own confirmation email entirely (email_confirm: true at
-- account creation, auth.service.ts). Custom token pair instead, with the
-- actual email sent via Resend -- the already-configured, already-working
-- email path in this codebase (booking.service.ts's confirmation email).
--
-- No FK to core.users, deliberately -- same pattern as every other table
-- in this project (documented in CLAUDE.md): referential integrity is
-- enforced in application code (existence check before insert), never at
-- the DB level.
--
-- token_hash, never the raw token -- same caution as every other sensitive
-- value in this codebase. The raw token only ever exists in the emailed
-- link and the one request that redeems it.
--
-- RLS enabled, no policies -- same access pattern as system.action_log/
-- notifications: both forgot-password and reset-password are public,
-- pre-authentication endpoints, so only the admin client ever touches this
-- table; there's no "a user reads their own row" case to carve a policy for.
-- ==========================================

CREATE TABLE IF NOT EXISTS core.password_reset_tokens (
  token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS password_reset_tokens_hash_unique ON core.password_reset_tokens (token_hash);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx ON core.password_reset_tokens (user_id);

ALTER TABLE core.password_reset_tokens ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON core.password_reset_tokens TO service_role;
