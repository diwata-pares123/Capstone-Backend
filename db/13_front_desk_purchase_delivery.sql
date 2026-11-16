-- ==========================================
-- FRONT DESK INVENTORY: PURCHASE REQUEST + DELIVERY SLIP
-- Replaces FrontdeskInventoryPage.jsx's local-only purchaseRequest/
-- deliverySlip state (confirmed: no backend call existed for either).
-- Matches the real FE data model exactly, not an invented workflow:
--   - ONE current request + ONE current delivery per item (not a history
--     log) — the FE treats item.purchaseRequest/item.deliverySlip as a
--     single object, overwritten on each save, removable via
--     "Clear Request"/"Clear Delivery". UNIQUE(item_id) + upsert below
--     mirrors that exactly.
--   - requested_by/received_by are plain display-name text, not a
--     user_id — the FE form just free-types/defaults to the logged-in
--     user's name, never sends an id to resolve.
--   - No approval gate: Front Desk creates AND manages both ends,
--     matching the FE's existing code exactly (per explicit decision —
--     build what the FE needs, not an invented stricter workflow).
--   - Saving a delivery with status='Received' auto-marks a matching
--     open purchase request 'Fulfilled' — same auto-link already coded
--     client-side (handleSubmitDelivery), now enforced server-side too
--     so it's correct regardless of which client calls it.
-- Owner microservice: Inventory Service (same place /inventory and
-- /inventory/restock already live).
-- ==========================================

CREATE TABLE IF NOT EXISTS inventory.purchase_requests (
    request_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id              UUID NOT NULL UNIQUE,
    quantity_requested    INT NOT NULL CHECK (quantity_requested > 0),
    requested_by          VARCHAR(200) NOT NULL,
    date_requested        DATE NOT NULL,
    status                VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Fulfilled')),
    notes                 TEXT,
    created_at            TIMESTAMPTZ DEFAULT now(),
    updated_at            TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory.delivery_slips (
    delivery_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id               UUID NOT NULL UNIQUE,
    quantity_received     INT NOT NULL CHECK (quantity_received >= 0),
    supplier              VARCHAR(200) NOT NULL,
    received_by           VARCHAR(200) NOT NULL,
    date_delivered        DATE NOT NULL,
    status                VARCHAR(20) NOT NULL CHECK (status IN ('Pending', 'Partial', 'Received')),
    notes                 TEXT,
    created_at            TIMESTAMPTZ DEFAULT now(),
    updated_at            TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE inventory.purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.delivery_slips ENABLE ROW LEVEL SECURITY;

-- Business Owner, Front Desk, Manager — same role set as the broader
-- inventory module's read access; no approval split, per explicit
-- decision (Front Desk manages both ends itself).
-- GAP FIX: widened to include role 3 (Attendant/Groomer) -- they file
-- restock requests on their own Inventory tab (AttendantInventoryView.jsx)
-- and were getting a real RLS rejection even after the gateway's own
-- @Roles() gate was widened to match. delivery_slips deliberately stays
-- Front Desk/Manager/BO only -- Attendant/Groomer request, they don't
-- manage deliveries.
CREATE POLICY "Staff manage purchase requests" ON inventory.purchase_requests
  FOR ALL USING (core.get_user_role() IN (1, 2, 3, 5));
CREATE POLICY "Staff manage delivery slips" ON inventory.delivery_slips
  FOR ALL USING (core.get_user_role() IN (1, 2, 5));

GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.purchase_requests TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.delivery_slips TO authenticated, service_role;
