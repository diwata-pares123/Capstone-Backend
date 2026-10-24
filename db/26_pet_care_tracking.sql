-- ==========================================
-- WEIGH-IN / FEEDING LOG: 3 tables in qr_tracking, mirroring the FE's
-- own 3 separate local stores exactly (pawsitive_pet_weights,
-- pawsitive_pet_owner_food, pawsitive_pet_food_supply). The feeding-
-- guide math (RER formula) stays client-side — pure arithmetic, no
-- reason to move it server-side. No FK (established pattern).
-- ==========================================

CREATE TABLE IF NOT EXISTS qr_tracking.pet_weigh_ins (
  weigh_in_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_id UUID NOT NULL,
  weight_kg NUMERIC(6,2) NOT NULL CHECK (weight_kg > 0 AND weight_kg <= 200),
  recorded_by UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One active set of feeding instructions per pet — upserted, same
-- pattern as waivers (replace on re-entry, not a growing history).
CREATE TABLE IF NOT EXISTS qr_tracking.pet_feeding_instructions (
  instruction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_id UUID NOT NULL UNIQUE,
  food_name TEXT,
  grams_per_meal NUMERIC(8,2) CHECK (grams_per_meal IS NULL OR grams_per_meal > 0),
  meals_per_day INT CHECK (meals_per_day IS NULL OR meals_per_day > 0),
  recorded_by UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One active food-supply count per pet — same upsert reasoning.
-- customer_notified_at/by reset to null on a fresh count (owner dropped
-- off more food), matching the FE's exact semantics.
CREATE TABLE IF NOT EXISTS qr_tracking.pet_food_supply (
  supply_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_id UUID NOT NULL UNIQUE,
  food_name TEXT,
  food_left_grams NUMERIC(8,2) NOT NULL CHECK (food_left_grams >= 0),
  grams_per_day NUMERIC(8,2) CHECK (grams_per_day IS NULL OR grams_per_day > 0),
  recorded_by UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_notified_at TIMESTAMPTZ,
  customer_notified_by UUID
);

ALTER TABLE qr_tracking.pet_weigh_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_tracking.pet_feeding_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_tracking.pet_food_supply ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON qr_tracking.pet_weigh_ins TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON qr_tracking.pet_feeding_instructions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON qr_tracking.pet_food_supply TO authenticated, service_role;
