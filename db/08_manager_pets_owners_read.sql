-- ==========================================
-- MANAGER READ ACCESS: core.pets, core.users (pet-owner rows)
-- Confirmed live: resolveNames() in booking.service.ts shows "Unknown
-- Pet"/"Unknown Owner" for every booking when the caller is Manager —
-- not because the data is missing (Business Owner resolves the exact
-- same pet_id/owner_id fine), but because core.pets has no role-5 SELECT
-- policy at all, and core.users' existing "staff can read pet-owner
-- rows" policy doesn't include role 5 either. Same root cause as
-- db/07_manager_booking_read.sql — role 5 is new, nothing in the
-- database was retroactively granted to it.
-- ==========================================

CREATE POLICY "Manager read pets" ON core.pets
  FOR SELECT USING (core.get_user_role() = 5);

CREATE POLICY "Manager read pet owners" ON core.users
  FOR SELECT USING (core.get_user_role() = 5 AND role_id = 4);
