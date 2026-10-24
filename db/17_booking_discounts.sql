-- ==========================================
-- DISCRETIONARY DISCOUNT WORKFLOW: booking.bookings
-- Front Desk requests a one-off % discount on a specific booking (pending/
-- confirmed only); Business Owner approves or rejects; Manager sees it
-- read-only. Columns live on bookings itself (same reasoning as
-- confirmed_by already there) — one active request per booking, no
-- separate history table needed, matches the FE's single-modal design.
--
-- total_price is NEVER overwritten (confirmed business decision): it stays
-- the original, authoritative quoted price. discount_amount is resolved
-- and stored server-side at request time from the real total_price — the
-- FE's own "Booking Total" field is a free-text input today, never trusted.
-- Net revenue = total_price - discount_amount, computed at read-time only
-- where discount_status = 'approved'.
-- ==========================================

-- No FK on discount_requested_by/discount_reviewed_by — confirmed live that
-- this table has zero cross-schema FKs today (owner_id/pet_id both accept
-- nonexistent UUIDs with no violation); referential integrity here is an
-- application-layer concern same as everywhere else in this table, not a
-- DB-level constraint tying booking's schema to core's.
ALTER TABLE booking.bookings
  ADD COLUMN IF NOT EXISTS discount_status TEXT CHECK (discount_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5,2) CHECK (discount_percent IS NULL OR (discount_percent > 0 AND discount_percent <= 100)),
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10,2) CHECK (discount_amount IS NULL OR discount_amount >= 0),
  ADD COLUMN IF NOT EXISTS discount_reason TEXT,
  ADD COLUMN IF NOT EXISTS discount_requested_by UUID,
  ADD COLUMN IF NOT EXISTS discount_reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS discount_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS discount_decision_note TEXT;
