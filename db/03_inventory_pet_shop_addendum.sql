-- ==========================================
-- INVENTORY SCHEMA — PET SHOP FEATURE ADDENDUM
-- Adds: wishlist, cart_items, orders, order_items (all new tables)
-- Extends: inventory.inventory (4 new columns)
-- Convention: PK only, no FK constraints (per team decision — every
-- cross-table relationship is resolved by application code via separate
-- API calls, never by a database-level foreign key or SQL join).
-- Owner microservice: Inventory Service (Codebase C) only. Nothing here
-- is read or written by any other microservice's schema.
-- ==========================================

-- 1. Extend inventory.inventory for shop display
ALTER TABLE inventory.inventory
  ADD COLUMN IF NOT EXISTS image_urls TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_new BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_sale BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS sale_price NUMERIC(10,2);

-- 2. Wishlist
CREATE TABLE IF NOT EXISTS inventory.wishlist (
    wishlist_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    item_id UUID NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_wishlist_item UNIQUE (user_id, item_id)
);

-- 3. Cart
CREATE TABLE IF NOT EXISTS inventory.cart_items (
    cart_item_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    item_id UUID NOT NULL,
    quantity INT NOT NULL DEFAULT 1 CHECK (quantity > 0),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_cart_item UNIQUE (user_id, item_id)
);

-- 4. Orders + order line items
CREATE TABLE IF NOT EXISTS inventory.orders (
    order_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    delivery_method VARCHAR(20) NOT NULL DEFAULT 'pickup',
    delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
    subtotal NUMERIC(10,2) NOT NULL,
    total NUMERIC(10,2) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory.order_items (
    order_item_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL,
    item_id UUID NOT NULL,
    quantity INT NOT NULL,
    unit_price NUMERIC(10,2) NOT NULL,
    subtotal NUMERIC(10,2) NOT NULL
);

-- 5. RLS
ALTER TABLE inventory.wishlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Pet owner manage own wishlist" ON inventory.wishlist
  FOR ALL USING (core.get_user_role() = 4 AND user_id = auth.uid());
CREATE POLICY "Pet owner manage own cart" ON inventory.cart_items
  FOR ALL USING (core.get_user_role() = 4 AND user_id = auth.uid());
CREATE POLICY "Pet owner manage own orders" ON inventory.orders
  FOR ALL USING (core.get_user_role() = 4 AND user_id = auth.uid());
CREATE POLICY "BO/FD read all orders" ON inventory.orders
  FOR SELECT USING (core.get_user_role() IN (1, 2));
CREATE POLICY "Pet owner read own order items" ON inventory.order_items
  FOR SELECT USING (order_id IN (SELECT order_id FROM inventory.orders WHERE user_id = auth.uid()));
CREATE POLICY "BO/FD read all order items" ON inventory.order_items
  FOR SELECT USING (core.get_user_role() IN (1, 2));

-- Checkout inserts order_items as the Pet Owner's own session — the
-- original policy set above only covered SELECT, which silently blocked
-- every real checkout from ever writing its line items. Found via live
-- testing, not anticipated up front.
CREATE POLICY "Pet owner insert own order items" ON inventory.order_items
  FOR INSERT WITH CHECK (order_id IN (SELECT order_id FROM inventory.orders WHERE user_id = auth.uid()));

-- 6. Additional policy on the pre-existing inventory.inventory table
CREATE POLICY "Pet owner read active products" ON inventory.inventory
  FOR SELECT USING (core.get_user_role() = 4 AND is_active = true);

-- 7. Staff order fulfillment (Business Owner / Front Desk) — lets staff
-- actually change an order's status after checkout creates it as
-- 'pending'. Only a SELECT policy existed for staff before this.
CREATE POLICY "BO/FD update all orders" ON inventory.orders
  FOR UPDATE USING (core.get_user_role() IN (1, 2));
