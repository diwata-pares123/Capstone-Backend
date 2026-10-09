-- ==========================================
-- MANAGER READ ACCESS: booking.bookings
-- Confirmed live: Front Desk and Business Owner already read
-- booking.bookings fine via their own user-scoped client (an existing
-- policy already grants role_id IN (1, 2) — exact text unknown, not in
-- any repo file). A Manager-scoped read of the same table silently
-- returned zero rows, same symptom as the inventory.inventory gap
-- earlier. Additive policy, same reasoning as that fix: add a new
-- permissive SELECT policy for role 5 rather than alter a policy whose
-- current definition isn't visible from here.
-- ==========================================

CREATE POLICY "Manager read bookings" ON booking.bookings
  FOR SELECT USING (core.get_user_role() = 5);
