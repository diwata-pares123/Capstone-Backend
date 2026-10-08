-- ==========================================
-- STAFF SHIFT SCHEDULE + ATTENDANCE
-- Adds: staff.shift_schedule, staff.attendance
-- Convention: PK only, no FK constraints — same as every other migration
-- in this project.
--
-- Field shapes grounded directly in Capstone-Frontend's
-- ManagerStaffPage.jsx / ManagerStaffProfilePage.jsx / data/staffData.js
-- (currently 100% demo data, no backend at all):
--   - Schedule is weekly-recurring (one row per staff per weekday),
--     not date-specific — matches staffSchedule's shape exactly.
--   - Attendance status is one of 4 real values: on_time, late, absent,
--     on_leave — computed once, at clock-in. "Clocked In" as a separate
--     status was in the old demo data but not in the FE dev's restated
--     spec; "still on shift" is simply clock_out IS NULL, so it isn't a
--     fifth stored status. "No record" (no row exists for a date) is a
--     frontend fallback, never stored.
--   - "Veterinarian"/"Trainer" in the demo staffList don't correspond to
--     any role_id in core.roles — dropped per business decision; the real
--     staff directory is Front Desk/Attendant-Groomer/Manager, already
--     covered by GET /auth/accounts (role_id 2, 3, 5), no new table.
--   - Designated pets/customers (staffAssignments in the demo) is NOT a
--     new table — derived live from booking.bookings.assigned_staff_id,
--     confirmed this can answer it without new storage.
--
-- Business decisions this schema encodes:
--   - "Late" is computed server-side at clock-in, comparing against that
--     day's scheduled shift_start with a 10-minute grace period.
--   - "Absent"/"On Leave" are never inferred automatically — only Front
--     Desk or Manager can set them.
-- ==========================================

CREATE SCHEMA IF NOT EXISTS staff;

-- One row per staff member per weekday (0=Sun..6=Sat, same convention as
-- facility.care_tasks.weekdays). Upserted on (staff_id, day_of_week) —
-- there's always exactly one definition per day, replaced in place when
-- a Manager edits it, not versioned.
CREATE TABLE IF NOT EXISTS staff.shift_schedule (
    schedule_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id      UUID NOT NULL,
    day_of_week   INT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    shift_start   TIME,
    shift_end     TIME,
    is_day_off    BOOLEAN NOT NULL DEFAULT false,
    updated_by    UUID NOT NULL,
    updated_at    TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_staff_weekday UNIQUE (staff_id, day_of_week)
);

-- One row per staff member per calendar date. A self clock-in creates the
-- row; the matching clock-out updates it. Front Desk/Manager can also
-- create or correct a row directly (Absent/On Leave, or fixing a missed
-- clock-in) — that's why clock_in/clock_out are nullable.
CREATE TABLE IF NOT EXISTS staff.attendance (
    attendance_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id       UUID NOT NULL,
    date           DATE NOT NULL,
    clock_in       TIMESTAMPTZ,
    clock_out      TIMESTAMPTZ,
    status         VARCHAR(20) NOT NULL CHECK (status IN ('on_time', 'late', 'absent', 'on_leave')),
    marked_by      UUID,  -- set when Front Desk/Manager manually records or corrects this row; NULL for a normal self clock-in
    created_at     TIMESTAMPTZ DEFAULT now(),
    updated_at     TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_staff_date UNIQUE (staff_id, date)
);

-- RLS
ALTER TABLE staff.shift_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff.attendance ENABLE ROW LEVEL SECURITY;

-- Schedule: Business Owner and Manager only, both read and write — no
-- self-service "my schedule" page exists in the frontend yet, so staff
-- self-read isn't granted. Easy to widen later if that's built.
CREATE POLICY "BO/Manager manage schedule" ON staff.shift_schedule
  FOR ALL USING (core.get_user_role() IN (1, 5));

-- Attendance: three separate concerns, three separate policies.
-- 1. A staff member can see and manage their own attendance record
--    (clock in, clock out) — enforced by auth.uid(), not role, so it
--    covers Front Desk (2), Attendant/Groomer (3), and Manager (5) alike.
CREATE POLICY "Staff manage own attendance" ON staff.attendance
  FOR ALL USING (staff_id = auth.uid()) WITH CHECK (staff_id = auth.uid());

-- 2. Business Owner and Manager can read anyone's attendance (the Staff
--    tab and staff profile page).
CREATE POLICY "BO/Manager read all attendance" ON staff.attendance
  FOR SELECT USING (core.get_user_role() IN (1, 5));

-- 3. Front Desk or Manager can create/correct any staff member's record
--    — this is the only path to Absent/On Leave, which can't be inferred
--    from clock-in behavior, per business decision.
CREATE POLICY "FD/Manager mark any attendance" ON staff.attendance
  FOR ALL USING (core.get_user_role() IN (2, 5)) WITH CHECK (core.get_user_role() IN (2, 5));

-- Grants — confirmed necessary this session: RLS alone does nothing
-- without the base table privilege underneath it.
GRANT USAGE ON SCHEMA staff TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON staff.shift_schedule TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON staff.attendance TO authenticated, service_role;
