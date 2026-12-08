-- Run ONCE per database, as the owner / admin role (e.g. neondb_owner), AFTER
-- running `npm run db:migrate`. Replace the password first (use a generator,
-- >= 32 random characters) and never commit the real value.
--
-- Why: Postgres row level security is bypassed by superusers, by roles with
-- BYPASSRLS (Neon's default owner has it) and, unless FORCE is set, by the table
-- owner. The web application must therefore connect as a role that has none of
-- those attributes, otherwise tenant isolation silently does nothing.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    CREATE ROLE ems_app LOGIN PASSWORD 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO ems_app;
GRANT SELECT ON institutions TO ems_app;
GRANT UPDATE (name, type, timezone, loan_days, max_active_loans, grade_scale) ON institutions TO ems_app;
GRANT SELECT, INSERT, UPDATE ON users, memberships, books, borrow_records TO ems_app;
GRANT SELECT, INSERT, UPDATE ON academic_years, subjects, classes, enrolments, attendance_records, assessments, marks TO ems_app;
GRANT SELECT, INSERT ON audit_logs TO ems_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON timetable_slots TO ems_app;
GRANT SELECT, INSERT, UPDATE ON fee_charges, fee_payments TO ems_app;
GRANT SELECT, INSERT ON announcements, announcement_reads TO ems_app;
GRANT UPDATE (archived_at, archived_by) ON announcements TO ems_app;
GRANT SELECT, INSERT ON guardian_links TO ems_app;
GRANT UPDATE (revoked_at, revoked_by) ON guardian_links TO ems_app;
GRANT SELECT, INSERT ON guardian_invites TO ems_app;
GRANT SELECT, INSERT ON fee_reminders TO ems_app;
GRANT UPDATE (accepted_at, accepted_by, revoked_at) ON guardian_invites TO ems_app;
GRANT SELECT, INSERT ON account_tokens TO ems_app;
GRANT UPDATE (used_at) ON account_tokens TO ems_app;
GRANT DELETE ON academic_years, subjects, classes, assessments, books TO ems_app;
GRANT UPDATE (title, body) ON announcements TO ems_app;
GRANT UPDATE (relationship) ON guardian_links TO ems_app;
GRANT EXECUTE ON FUNCTION app_current_institution(), app_current_user() TO ems_app;

-- Verify (expect: ems_app | f | f)
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'ems_app';
