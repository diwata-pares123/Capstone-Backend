-- ==========================================
-- ATTENDANT/GROOMER: READ ACCESS TO OWN ASSIGNED BOOKINGS
-- Powers the Attendant/Groomer Dashboard's "My Schedule" + the
-- In Progress/Pending/Completed metric boxes, via the same
-- GET /booking/manage/list endpoint Business Owner/Front Desk/Manager
-- already use (role 3 was just added to its @Roles list) — no new
-- endpoint, scoping is enforced here by RLS, same pattern as
-- db/07_manager_booking_read.sql.
--
-- Scoped strictly to assigned_staff_id = caller: an Attendant/Groomer
-- sees ONLY bookings assigned to themselves, never the full staff-wide
-- list Business Owner/Front Desk/Manager get from the same endpoint.
-- ==========================================

CREATE POLICY "Attendant read own assigned bookings" ON booking.bookings
  FOR SELECT
  USING (core.get_user_role() = 3 AND assigned_staff_id = auth.uid());
