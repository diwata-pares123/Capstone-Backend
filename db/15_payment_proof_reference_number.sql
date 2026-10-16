-- ==========================================
-- PAYMENT PROOF: REFERENCE NUMBER
-- FE refinement: the Pet Owner now also types in the actual GCash/bank
-- transaction reference number, so Front Desk has a second signal to
-- cross-check against the screenshot (not a replacement for either the
-- screenshot or the claimed amount). Additive only — every existing
-- field on billing.payment_proofs keeps its current shape.
--
-- DEFAULT '' exists only so this ALTER doesn't fail against rows
-- already created by this feature's own live testing — the app layer
-- (UploadPaymentProofDto) enforces "required, non-empty" for every new
-- upload from here on; no format restriction (fixed-length numeric,
-- etc.) since this covers both GCash and bank transfers, and bank
-- reference formats vary too much across providers to validate safely.
-- ==========================================

ALTER TABLE billing.payment_proofs
  ADD COLUMN IF NOT EXISTS reference_number VARCHAR(100) NOT NULL DEFAULT '';

UPDATE billing.payment_proofs
  SET reference_number = '(submitted before this field existed)'
  WHERE reference_number = '';
