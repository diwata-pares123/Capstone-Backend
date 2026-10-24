-- ==========================================
-- GROOMER/ATTENDANT EQUIPMENT & CONSUMABLES: inventory.grooming_supplies
-- Front Desk's own shop inventory (what's sold to customers) is a
-- completely separate table/concept — this is never sold, used only
-- during grooming/attendant work. Lives in inventory-service because the
-- shape (stock, low-stock threshold, restock requests) is identical to
-- everything else that service already owns — confirmed this session:
-- an equipment row carries stock AND condition together (not
-- stock-vs-condition), so this is one table, condition just stays null
-- for consumables and low_stock_threshold stays null for equipment.
-- No FK on restock_requested_by (established no-cross-schema-FK pattern).
-- ==========================================

CREATE TABLE IF NOT EXISTS inventory.grooming_supplies (
  supply_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('consumable', 'equipment')),
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  stock NUMERIC(10,2) NOT NULL DEFAULT 0,
  low_stock_threshold NUMERIC(10,2),
  condition TEXT CHECK (condition IS NULL OR condition IN ('Good', 'Needs Maintenance', 'Damaged')),
  restock_requested_at TIMESTAMPTZ,
  restock_requested_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE inventory.grooming_supplies ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.grooming_supplies TO authenticated, service_role;
