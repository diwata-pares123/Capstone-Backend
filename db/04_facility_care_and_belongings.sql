-- ==========================================
-- FACILITY CARE SCHEDULE + PET BELONGINGS
-- Adds: facility.care_tasks, facility.care_completions,
--       qr_tracking.pet_belongings
-- Convention: PK only, no FK constraints (per team decision — every
-- cross-table relationship is resolved by application code via separate
-- API calls, never by a database-level foreign key or SQL join).
-- Owner microservice: QR Tracking Service (reuses the existing TCP
-- service rather than standing up a new one — this is operational
-- facility data, not pet-tracking data, but it's small enough that a
-- dedicated microservice isn't worth the extra Docker/infra surface yet).
--
-- New role: role_id 5 = Manager. Scoped here to operational access only
-- (facility care read/write, belongings read) — NOT added to any
-- existing Business-Owner-only policy or endpoint. See
-- apps/api/src/auth/dto/signup.dto.ts for the updated role_id doc.
-- ==========================================

-- 0. Register the new role. core.roles is a live lookup table (role_id,
-- role_name, description) that isn't version-controlled elsewhere in this
-- repo — confirmed live before writing this: role_id 1-4 already exist
-- there (business_owner, front_desk, attendant_groomer, pet_owner). This
-- INSERT is what actually makes role_id 5 real; everything below only
-- grants that role_id access once it exists.
INSERT INTO core.roles (role_id, role_name, description)
VALUES (5, 'manager', 'Operational oversight: facility care schedule, inventory, staff, feedback, pet profiles — no executive dashboard or financial reports')
ON CONFLICT (role_id) DO NOTHING;

-- 1. Facility care schema
CREATE SCHEMA IF NOT EXISTS facility;

-- 2. Task definitions (the recurring schedule itself)
CREATE TABLE IF NOT EXISTS facility.care_tasks (
    task_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type          VARCHAR(20) NOT NULL CHECK (type IN ('disinfection', 'sanitation', 'aircon')),
    title         VARCHAR(200) NOT NULL,
    area          VARCHAR(100) NOT NULL,
    assignee      VARCHAR(50) NOT NULL,
    time_of_day   TIME NOT NULL,
    frequency     VARCHAR(10) NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'once')),
    weekdays      INT[],       -- weekly only: 0=Sun .. 6=Sat
    day_of_month  INT,         -- monthly only: 1-31
    every_months  INT,         -- monthly only: recurrence interval
    start_date    DATE,        -- optional cutoff; required for monthly recurrence math
    once_date     DATE,        -- once only
    notes         TEXT,
    created_by    UUID NOT NULL,
    created_at    TIMESTAMPTZ DEFAULT now(),
    updated_at    TIMESTAMPTZ DEFAULT now()
);

-- 3. Completion records. "Undone" is represented by the row's absence
-- (matches the frontend's own setCareDone: done=true inserts, done=false
-- deletes), not a boolean flag — avoids a separate "who un-marked it" case.
CREATE TABLE IF NOT EXISTS facility.care_completions (
    completion_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id          UUID NOT NULL,
    occurrence_date  DATE NOT NULL,
    completed_by     UUID NOT NULL,
    completed_at     TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_task_occurrence UNIQUE (task_id, occurrence_date)
);

-- 4. Pet belongings handed over at check-in. One row per booking,
-- upserted (not a history of changes) — matches the frontend's
-- getBelongings/saveBelongings, which only ever keep the latest state.
CREATE TABLE IF NOT EXISTS qr_tracking.pet_belongings (
    belonging_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id    UUID NOT NULL,
    basket        VARCHAR(2),           -- 'A'-'J', or NULL for "no belongings"
    items         TEXT[] DEFAULT '{}',
    note          TEXT,
    recorded_by   UUID NOT NULL,
    recorded_at   TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT unique_booking_belongings UNIQUE (booking_id)
);

-- 5. RLS
ALTER TABLE facility.care_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE facility.care_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_tracking.pet_belongings ENABLE ROW LEVEL SECURITY;

-- Facility care: Front Desk (2) and Manager (5) manage task definitions.
-- Front Desk, Pet Attendant/Groomer (3), and Manager can all read and
-- mark occurrences done/undone — matches "available to any staff viewer"
-- from the original feature ask. Business Owner (1) is deliberately left
-- out: BussOwnerView has no Facility Care tab today.
CREATE POLICY "FD/Manager manage care tasks" ON facility.care_tasks
  FOR ALL USING (core.get_user_role() IN (2, 5));
CREATE POLICY "Staff read care tasks" ON facility.care_tasks
  FOR SELECT USING (core.get_user_role() IN (2, 3, 5));

CREATE POLICY "Staff mark completions" ON facility.care_completions
  FOR ALL USING (core.get_user_role() IN (2, 3, 5));

-- Belongings: Front Desk writes at check-in; Front Desk and
-- Attendant/Groomer read. Scoped to exactly what the frontend already
-- does (BelongingsModal writes, ScheduleView reads) — not opened to
-- Manager or Business Owner since there's no evidence either view uses
-- it; easy to widen later if that changes.
CREATE POLICY "Front desk manage belongings" ON qr_tracking.pet_belongings
  FOR ALL USING (core.get_user_role() = 2);
CREATE POLICY "Staff read belongings" ON qr_tracking.pet_belongings
  FOR SELECT USING (core.get_user_role() IN (2, 3));

-- 6. Grants. RLS only restricts rows on top of an existing privilege — it
-- does not grant one. New tables created via the SQL editor don't inherit
-- the authenticated/service_role privileges the rest of this project's
-- tables already have, confirmed live: even the service-role client got
-- "permission denied for table pet_belongings" until this ran.
GRANT USAGE ON SCHEMA facility TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON facility.care_tasks, facility.care_completions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON qr_tracking.pet_belongings TO authenticated, service_role;
