-- ==========================================
-- SOP CHECKLIST COMPLETIONS: qr_tracking.sop_completions (new table)
-- Checklist items themselves are hardcoded per role in the FE
-- (SOP_ITEMS in operationsStore.js) — only completions need persisting.
-- item_id matches the FE's own fixed string ids (e.g. 'fd-1') directly,
-- no separate items table needed. No FK (established no-cross-schema-FK
-- pattern); "ownerless feature" precedent (same home as Promotions,
-- Facility Care, Audit Log, Notifications).
-- ==========================================

CREATE TABLE IF NOT EXISTS qr_tracking.sop_completions (
  completion_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id TEXT NOT NULL,
  completion_date DATE NOT NULL,
  completed_by UUID NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (item_id, completion_date)
);

ALTER TABLE qr_tracking.sop_completions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON qr_tracking.sop_completions TO authenticated, service_role;
