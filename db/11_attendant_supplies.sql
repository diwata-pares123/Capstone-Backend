-- ==========================================
-- ATTENDANT/GROOMER "SUPPLIES" TRACKING
-- Adds: inventory.water_supply, inventory.water_log,
--       inventory.guest_items
-- Powers AttendantInventoryView.jsx's water log + lendable guest-item
-- tracking, which the existing inventory.inventory catalog cannot model
-- (it's a single-number stock_quantity per product, not a shared gallons
-- level with a usage log, and not a per-state unit-count tracker).
-- Owner microservice: Inventory Service (same place /inventory catalog
-- logic already lives), per the FE dev's own request for consistency.
-- Convention: PK only, no FK constraints (per team decision — every
-- cross-table relationship is resolved by application code).
-- ==========================================

-- 1. Distilled water — one shared facility-wide level, not a per-item
-- catalog row. Singleton table (id always 1) so there's exactly one
-- current state; water_log is the append-only history of every change.
CREATE TABLE IF NOT EXISTS inventory.water_supply (
    id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    current_gallons       NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (current_gallons >= 0),
    capacity_gallons      NUMERIC(10,2) NOT NULL,
    low_stock_threshold   NUMERIC(10,2) NOT NULL,
    updated_at            TIMESTAMPTZ DEFAULT now()
);

-- Seed the singleton row — the service layer only ever UPDATEs this,
-- never INSERTs, so it must exist before the first real request.
INSERT INTO inventory.water_supply (id, current_gallons, capacity_gallons, low_stock_threshold)
VALUES (1, 0, 100, 20)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS inventory.water_log (
    log_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    change      NUMERIC(10,2) NOT NULL,  -- positive = delivery/refill, negative = usage
    note        TEXT,
    logged_by   UUID NOT NULL,
    logged_at   TIMESTAMPTZ DEFAULT now()
);

-- 2. Lendable guest items (toys, leashes, beds) — aggregate per-state unit
-- counts, not individually serialized units (nothing in the ask implies
-- per-unit IDs are tracked). Total units for an item = the sum of its 4
-- state columns.
CREATE TABLE IF NOT EXISTS inventory.guest_items (
    item_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name         VARCHAR(200) NOT NULL,
    category     VARCHAR(50),
    available    INT NOT NULL DEFAULT 0 CHECK (available >= 0),
    in_use       INT NOT NULL DEFAULT 0 CHECK (in_use >= 0),
    to_clean     INT NOT NULL DEFAULT 0 CHECK (to_clean >= 0),
    damaged      INT NOT NULL DEFAULT 0 CHECK (damaged >= 0),
    created_by   UUID NOT NULL,
    created_at   TIMESTAMPTZ DEFAULT now(),
    updated_at   TIMESTAMPTZ DEFAULT now()
);

-- 3. RLS
ALTER TABLE inventory.water_supply ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.water_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.guest_items ENABLE ROW LEVEL SECURITY;

-- Water: Business Owner, Attendant/Groomer, Manager — matches the FE
-- ask's role list exactly (role 2/Front Desk has no access to this tab).
-- Any of the three can log a change (refill, delivery, usage correction);
-- "oversight" for BO/Manager doesn't mean read-only, since either could
-- legitimately log a delivery too.
CREATE POLICY "Water supply read" ON inventory.water_supply
  FOR SELECT USING (core.get_user_role() IN (1, 3, 5));
CREATE POLICY "Water supply update" ON inventory.water_supply
  FOR UPDATE USING (core.get_user_role() IN (1, 3, 5));
CREATE POLICY "Water log read" ON inventory.water_log
  FOR SELECT USING (core.get_user_role() IN (1, 3, 5));
CREATE POLICY "Water log insert" ON inventory.water_log
  FOR INSERT WITH CHECK (core.get_user_role() IN (1, 3, 5));

-- Guest items: everyone in the same 3 roles can read and move units
-- between states (lend out / return / clean / damage) — that's the
-- day-to-day operational action. Defining a NEW item type (name/category)
-- is restricted to Business Owner/Manager at the gateway layer (same
-- split as Facility Care's "FD/Manager manage tasks" vs "staff execute"),
-- but RLS itself grants UPDATE broadly since the DB can't tell a
-- definition-edit apart from a state-move at the row level.
CREATE POLICY "Guest items read" ON inventory.guest_items
  FOR SELECT USING (core.get_user_role() IN (1, 3, 5));
CREATE POLICY "Guest items update" ON inventory.guest_items
  FOR UPDATE USING (core.get_user_role() IN (1, 3, 5));
CREATE POLICY "Guest items insert" ON inventory.guest_items
  FOR INSERT WITH CHECK (core.get_user_role() IN (1, 5));

-- 4. Grants — new tables don't inherit the inventory schema's existing
-- privileges, confirmed live for every other new table this session.
GRANT SELECT, INSERT, UPDATE ON inventory.water_supply TO authenticated, service_role;
GRANT SELECT, INSERT ON inventory.water_log TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON inventory.guest_items TO authenticated, service_role;
