-- ==========================================
-- BOOKING PRICING: total_price + amount_due_now
-- FE gap: booking.bookings had no price field at all — confirmed live,
-- a real GET /booking/my-bookings response has no price-related column.
-- Pet Owners had no way to know what a booking costs, and payment-proof
-- amounts for a booking were pure self-reported guesses.
--
-- amount_due_now is a FIXED reservation fee (100), not computed per
-- booking — same amount every time, set server-side (never trusted from
-- the client), matching the final design: every booking only ever
-- collects this fixed deposit upfront; the rest of total_price is
-- recognized as revenue once, in full, when the booking's service
-- request actually completes (qr_tracking.service_requests reaching
-- status='completed' — the real, existing check-out signal) — not
-- through a second payment-proof upload. This deliberately avoids
-- needing more than one payment_proofs row per booking, so no change
-- to that table's existing UNIQUE(reference_type, reference_id) design.
--
-- Not backfilled: historical bookings predate this feature entirely —
-- NULL on both columns for them is correct (there's nothing to recover),
-- revenue/proof logic treats a NULL total_price as "no pricing info,
-- not eligible for this flow" rather than inventing a number.
-- ==========================================

ALTER TABLE booking.bookings
  ADD COLUMN IF NOT EXISTS total_price NUMERIC(10,2) CHECK (total_price IS NULL OR total_price > 0);

ALTER TABLE booking.bookings
  ADD COLUMN IF NOT EXISTS amount_due_now NUMERIC(10,2) CHECK (amount_due_now IS NULL OR amount_due_now > 0);
