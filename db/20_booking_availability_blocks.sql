-- ==========================================
-- BOOKING AVAILABILITY BLOCKING: booking.availability_blocks (new table)
-- Front Desk/Manager can close a whole day (optionally scoped to one
-- service) or block an individual time slot. Purely additive — never
-- touches or cancels a booking already confirmed in that slot, matching
-- the FE's own existing BookingAvailabilityPage.jsx design exactly (its
-- staff grid already shows "Booked" slots as a distinct, untouchable
-- state from "Blocked" ones).
--
-- service_type_id NULL = "all services" (matches the FE's existing
-- service: 'all' sentinel exactly). time_slot NULL = whole day closed;
-- a specific "HH:MM" value = one slot blocked within an otherwise-open
-- day. No FK on service_type_id/created_by — matches this project's
-- confirmed no-cross-schema-FK pattern.
-- ==========================================

CREATE TABLE IF NOT EXISTS booking.availability_blocks (
  block_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  block_date DATE NOT NULL,
  service_type_id INT,
  time_slot TEXT,
  reason TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE booking.availability_blocks ENABLE ROW LEVEL SECURITY;

-- Every authenticated role needs to read this to render a calendar
-- (Pet Owner included) — not sensitive data, same openness as promotions.
CREATE POLICY "Any authenticated user can read availability blocks" ON booking.availability_blocks
  FOR SELECT USING (core.get_user_role() IS NOT NULL);

GRANT SELECT, INSERT, UPDATE, DELETE ON booking.availability_blocks TO authenticated, service_role;
