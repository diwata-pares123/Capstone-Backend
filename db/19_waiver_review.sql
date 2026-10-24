-- ==========================================
-- WAIVER REVIEW WORKFLOW: booking.waivers
-- Pet Owner uploads a scanned/photographed signed waiver at booking time;
-- Front Desk/Manager verify or reject it; check-in is blocked until
-- verified (confirmed business decisions — confirmation itself stays
-- ungated, only the physical check-in hand-off requires it).
--
-- scan_path: same private-bucket-reference pattern as
-- billing.payment_proofs.screenshot_path — the real scan lives in Storage,
-- not as a base64 blob in this row. One unique waiver per booking
-- (confirmed: zero duplicate booking_ids exist today), upserted on
-- re-upload so a rejected waiver can simply be replaced, same as a
-- rejected payment proof already works.
-- ==========================================

ALTER TABLE booking.waivers
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'verified', 'rejected')),
  ADD COLUMN IF NOT EXISTS scan_path TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reject_reason TEXT;

-- The 105 existing waivers predate this review flow entirely (old
-- text-only signature_data, no scan). Backfilled to verified so this
-- doesn't retroactively block check-in for any booking that already has
-- a signed waiver on file — only waivers submitted through the new
-- upload flow start out pending_review.
UPDATE booking.waivers SET status = 'verified' WHERE status = 'pending_review';

-- Supports upsert-on-reupload (one active waiver per booking), matching
-- payment_proofs' onConflict behavior. Partial: booking_id is nullable
-- and a null shouldn't collide with another null.
CREATE UNIQUE INDEX IF NOT EXISTS waivers_booking_id_unique ON booking.waivers (booking_id) WHERE booking_id IS NOT NULL;

-- Private Storage bucket for the scanned waiver itself — same
-- backend-mediated, admin-client-only pattern as payment-proofs.
INSERT INTO storage.buckets (id, name, public)
VALUES ('waiver-scans', 'waiver-scans', false)
ON CONFLICT (id) DO NOTHING;
