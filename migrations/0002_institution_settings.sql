-- =============================================================================
-- 0002  Institution settings: tenant-scoped edit access, least privilege
--
-- Until now the application role could only READ institutions. Administrators
-- now edit their own institution's settings, so the role needs UPDATE, but only
-- as narrowly as possible:
--   * row level security: a request can only ever touch ITS OWN institution row;
--   * column level grant: only the settings columns. `slug` (the public join
--     link) and `is_active` (suspending a tenant) stay out of the app's reach;
--     they are changed by an operator with the owner connection.
--
-- Reads stay open to the application role: sign-up resolves an institution from
-- its slug before any tenant context exists. ENABLE (not FORCE) is deliberate so
-- migrations and operator scripts running as the table owner are unaffected.
-- =============================================================================

ALTER TABLE "institutions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY "institutions_read" ON "institutions" FOR SELECT
  USING (true);--> statement-breakpoint

CREATE POLICY "institutions_update_own" ON "institutions" FOR UPDATE
  USING ("id" = app_current_institution())
  WITH CHECK ("id" = app_current_institution());--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT UPDATE ("name", "type", "timezone", "loan_days", "max_active_loans") ON "institutions" TO ems_app;
  END IF;
END $$;
