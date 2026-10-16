-- ==========================================
-- MANUAL PAYMENT PROOF UPLOAD & APPROVAL
-- FE gap: Pet Owners have no way to submit proof of a manual payment
-- (bank transfer/GCash screenshot) for a booking or shop order, and
-- Front Desk/Manager/BO have no review queue for it. No payment
-- gateway involved — this is a human-reviewed screenshot workflow.
--
-- payment_status is a NEW, separate column from each table's existing
-- operational `status` (booking.bookings.status / inventory.orders.status)
-- deliberately: those are closed enums already driving real logic
-- (slot-conflict checks, cancellable-status checks, the confirm-email
-- trigger) — reusing them for payment state would collide with that.
--
-- inventory.orders.payment_status is backfilled to 'paid' for every
-- existing non-cancelled row, matching exactly what already counted as
-- revenue before this migration (status != 'cancelled') — so historical
-- dashboard revenue numbers don't retroactively zero out.
-- booking.bookings.payment_status is NOT backfilled: bookings were never
-- counted as revenue directly before this (only their downstream
-- billing.invoices were, via the walk-in POS scan-and-pay flow), so
-- there is nothing to preserve — it only matters going forward.
--
-- Owner microservice for the new table: Billing Service. The actual
-- payment_status flag on each record stays owned by that record's own
-- service (booking-service / inventory-service) — billing-service only
-- ever reaches it via a TCP call, never a direct cross-schema write,
-- matching the write-boundary already held everywhere else in this
-- codebase (every service only ever WRITES its own schema; cross-schema
-- reads are fine and already happen elsewhere, e.g. the executive
-- dashboard).
-- ==========================================

ALTER TABLE booking.bookings
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
  CHECK (payment_status IN ('unpaid', 'pending_review', 'paid', 'rejected'));

ALTER TABLE inventory.orders
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
  CHECK (payment_status IN ('unpaid', 'pending_review', 'paid', 'rejected'));

UPDATE inventory.orders SET payment_status = 'paid' WHERE status != 'cancelled';

-- Found via live testing: inventory.orders was never GRANTed to
-- service_role in the original schema (RLS and table-level GRANTs are
-- separate layers — the admin client bypasses RLS but still hit
-- "permission denied for table orders" on the service_role connection
-- itself). Every other admin-client write this session has worked
-- because its table happened to already have this grant; this one
-- didn't. Safe/idempotent to re-run.
GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.orders TO service_role;

CREATE TABLE IF NOT EXISTS billing.payment_proofs (
    proof_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_type  VARCHAR(10) NOT NULL CHECK (reference_type IN ('booking', 'order')),
    reference_id    UUID NOT NULL,
    owner_id        UUID NOT NULL,
    -- Self-reported for bookings (no price list exists on a booking
    -- itself — Front Desk visually verifies the screenshot matches
    -- before approving); server-resolved from inventory.orders.total
    -- for orders, never trusted from the client for that case.
    amount          NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    screenshot_path TEXT NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected')),
    reviewed_by     UUID,
    reject_reason   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (reference_type, reference_id)
);

ALTER TABLE billing.payment_proofs ENABLE ROW LEVEL SECURITY;

-- Pet Owner manages (uploads/re-uploads) only their own proof. Writes
-- actually go through the admin client in code (same "RLS silently
-- matches 0 rows" caution already learned the hard way elsewhere this
-- project), but the policy still matters for the Pet Owner's own
-- read-my-status call, which uses the user-scoped client directly.
CREATE POLICY "Owner manages own payment proof" ON billing.payment_proofs
  FOR ALL USING (core.get_user_role() = 4 AND owner_id = auth.uid())
  WITH CHECK (core.get_user_role() = 4 AND owner_id = auth.uid());

-- Front Desk/Manager/Business Owner review and read everything.
CREATE POLICY "Staff manage payment proofs" ON billing.payment_proofs
  FOR ALL USING (core.get_user_role() IN (1, 2, 5));

GRANT SELECT, INSERT, UPDATE, DELETE ON billing.payment_proofs TO authenticated, service_role;

-- Private Storage bucket for the screenshots themselves. All access
-- (upload + signed-URL generation for viewing) goes through the admin
-- client server-side — backend-mediated, matching how every other
-- upload-like flow in this codebase works (e.g. Promotions images),
-- just backed by Storage instead of a Postgres column since proof
-- images are an unbounded, per-transaction dataset rather than a
-- handful of curated marketing assets.
INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-proofs', 'payment-proofs', false)
ON CONFLICT (id) DO NOTHING;
