-- ==========================================
-- PROMOTIONS ARCHIVE/RESTORE: marketing.promotions
-- GAP FIX: the FE's archive/restore was entirely local (promoArchiveStore,
-- localStorage) layered on top of the backend's full, unfiltered list —
-- meaning an "archived" promo was never actually hidden from real
-- customers on a different browser/device, since GET /promotions is the
-- public, unauthenticated landing-page route and the archive flag only
-- ever lived in the staff member's own browser who archived it.
--
-- Same is_active soft-delete pattern already used for pets/staff/
-- inventory. No FK involved (this table already has none). Default true
-- so every existing promotion stays visible with zero behavior change
-- until explicitly archived.
-- ==========================================

ALTER TABLE marketing.promotions
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
