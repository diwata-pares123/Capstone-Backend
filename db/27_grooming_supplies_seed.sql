-- GAP FIX: inventory.grooming_supplies had zero rows and no create endpoint,
-- so the Groomer's "Use 1" / "Request Restock" / "Update Condition" actions
-- had nothing to act on once the FE switches off its local demo data.
-- Seeded from the frontend's own existing DEMO_SUPPLIES reference list
-- (groomingStore.js) — the exact 14 items that screen was already designed
-- and tested against, so FE needs zero changes once this lands.
insert into inventory.grooming_supplies (kind, name, unit, stock, low_stock_threshold, condition) values
  ('consumable', 'Hypoallergenic Shampoo', 'bottles', 6, 3, null),
  ('consumable', 'Oatmeal Conditioner', 'bottles', 2, 3, null),
  ('consumable', 'Ear Cleaning Solution', 'bottles', 4, 2, null),
  ('consumable', 'Cotton Balls', 'packs', 8, 3, null),
  ('consumable', 'Grooming Wipes', 'packs', 0, 2, null),
  ('consumable', 'Styptic Powder', 'jars', 1, 1, null),
  ('consumable', 'Pet Cologne', 'bottles', 5, 2, null),
  ('equipment', 'Electric Clippers', 'units', 3, null, 'Good'),
  ('equipment', 'Clipper Blades (#10)', 'pcs', 6, null, 'Needs Maintenance'),
  ('equipment', 'Grooming Scissors', 'pairs', 4, null, 'Good'),
  ('equipment', 'Slicker Brushes', 'pcs', 5, null, 'Good'),
  ('equipment', 'Nail Clippers', 'pcs', 3, null, 'Good'),
  ('equipment', 'High-Velocity Dryer', 'units', 2, null, 'Damaged'),
  ('equipment', 'Grooming Table', 'units', 2, null, 'Good');
