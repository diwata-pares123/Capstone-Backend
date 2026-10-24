-- ==========================================
-- NOTIFICATIONS (new table): system.notifications
-- Gateway-owned, not a microservice — notifications are triggered by
-- events from every other service (booking confirmed, payment reviewed,
-- discount approved, etc.), and this codebase's own rule is that only
-- the gateway orchestrates cross-service concerns, no microservice calls
-- another directly. The gateway is also the only place that already sees
-- every one of these actions succeed, so it writes here directly.
--
-- audience: 'frontdesk' | 'pet_attendant' | 'pet_groomer' | 'owner:<user_id>'
-- — fixes the FE's local-only version, which matched a Pet Owner by
-- lowercased name/email string instead of their real user_id.
--
-- read is shared per-audience (not per-individual-reader), matching the
-- FE's own existing markNotificationsRead semantics exactly — for a
-- role-shared audience like 'frontdesk', one staff member marking it
-- read clears it for the whole role, same as today's local version.
--
-- Same access pattern as system.action_log: RLS enabled, no policies —
-- all access goes through the admin client with authorization enforced
-- by the gateway's own @Roles, not by RLS.
-- ==========================================

CREATE TABLE IF NOT EXISTS system.notifications (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  audience TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE system.notifications ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON system.notifications TO authenticated, service_role;
