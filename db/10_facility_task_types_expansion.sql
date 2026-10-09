-- ==========================================
-- FACILITY CARE: NEW TASK TYPES (feeding, potty break, CCTV check-in)
-- Powers the Attendant/Groomer Dashboard's "My Tasks" widget, which
-- previously showed these as hardcoded mock data with no backend concept
-- at all. Reuses the existing facility.care_tasks/care_completions
-- tables and CRUD (apps/qr-tracking/src/qr-tracking.service.ts) — same
-- scheduling (daily/weekly/monthly/once) and completion-tracking
-- infrastructure as disinfection/sanitation/aircon, just new `type`
-- values. No schema/column changes, no new RLS policies — the existing
-- "Staff read care tasks" / "Staff mark completions" policies (role 3
-- included) and "FD/Manager manage care tasks" policy already cover
-- these the same as the original 3 types.
--
-- Scoping to a specific Attendant/Groomer: the existing `assignee`
-- column already does this at the role/duty level ('Pet Attendant' /
-- 'Pet Groomer' / 'Front Desk' / 'All Staff' / 'Aircon Technician'),
-- matching each staff member's own `specialization` (now returned on
-- login, see auth.service.ts). "My Tasks" = care_tasks where assignee
-- matches the caller's specialization-mapped label, or 'All Staff' —
-- computed on the frontend from GET /facility/care-tasks, same as every
-- other list-then-filter view in this app. No new endpoint needed.
-- ==========================================

ALTER TABLE facility.care_tasks DROP CONSTRAINT IF EXISTS care_tasks_type_check;
ALTER TABLE facility.care_tasks ADD CONSTRAINT care_tasks_type_check
  CHECK (type IN ('disinfection', 'sanitation', 'aircon', 'feeding', 'potty_break', 'cctv_checkin'));
