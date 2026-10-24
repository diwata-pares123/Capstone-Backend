-- ==========================================
-- CASH TALLY: billing.cash_transactions + billing.cash_tallies
-- Front Desk logs individual cash transactions as they happen through
-- the day (confirmed live: type is NOT derivable from real
-- payment_method data — that column exists but is 100% null across
-- every row in this database, so this has to be manually logged, same
-- as the FE already does). The daily tally's expected_cash is NOT
-- stored — computed at read time as opening_float + that day's logged
-- transactions, matching the FE's own exact formula. No FK (established
-- no-cross-schema-FK pattern).
-- ==========================================

CREATE TABLE IF NOT EXISTS billing.cash_transactions (
  transaction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_date DATE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Booking balance', 'Shop sale', 'Walk-in service', 'Other')),
  reference TEXT,
  customer TEXT,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  recorded_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing.cash_tallies (
  tally_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tally_date DATE NOT NULL UNIQUE,
  opening_float NUMERIC(10,2) NOT NULL DEFAULT 0,
  counted_cash NUMERIC(10,2) NOT NULL,
  counted_by UUID NOT NULL,
  notes TEXT,
  reviewed BOOLEAN NOT NULL DEFAULT false,
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE billing.cash_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.cash_tallies ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON billing.cash_transactions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON billing.cash_tallies TO authenticated, service_role;
