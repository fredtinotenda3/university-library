-- Lets administrators remove records that were never used, and edit more of what they created.
-- Deleting a used record is still impossible: composite foreign keys (and the checks in the application) refuse it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT DELETE ON "academic_years", "subjects", "classes", "assessments", "books" TO ems_app;
    GRANT UPDATE ("title", "body") ON "announcements" TO ems_app;
    GRANT UPDATE ("relationship") ON "guardian_links" TO ems_app;
  END IF;
END $$;
