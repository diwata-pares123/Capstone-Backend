-- ==========================================
-- QR GENERATION: UPDATE policy fix for core.pets
-- Same bug class already fixed this session for Manager/inventory
-- ("INSERT ... RETURNING needs a SELECT policy too") — here it's the
-- write-side sibling: UPDATE ... RETURNING needs an UPDATE policy, and
-- none existed for core.pets at all. Confirmed live: Front Desk (which
-- CAN already read any pet via a pre-existing SELECT policy) still got
-- "Cannot coerce the result to a single JSON object" from
-- generatePetQrCode's update().select().single() — 0 rows matched the
-- UPDATE because no role had UPDATE rights on this table, period.
--
-- Two policies, matching the real flow confirmed from the FE source
-- (MyPetPage.jsx calls POST /tracking/generate with the OWNER's own
-- token immediately after registerPet(), not staff doing it later):
--   - Staff (1, 2): any pet, no ownership restriction — matches the
--     gateway's existing broad intent for staff-driven QR issuance.
--   - Pet Owner (4): ONLY their own pet. Without this scope, any pet
--     owner could call /tracking/generate with another owner's real
--     pet_id (enumerable UUIDs aren't secret) and silently overwrite
--     that pet's qr_code_id — enforced here at the DB layer, not in
--     application code, same as every other ownership scope this
--     session (bookings, feedback, etc.).
-- ==========================================

CREATE POLICY "Staff generate pet QR codes" ON core.pets
  FOR UPDATE USING (core.get_user_role() IN (1, 2))
  WITH CHECK (core.get_user_role() IN (1, 2));

CREATE POLICY "Pet owner generate own pet QR code" ON core.pets
  FOR UPDATE USING (core.get_user_role() = 4 AND owner_id = auth.uid())
  WITH CHECK (core.get_user_role() = 4 AND owner_id = auth.uid());
