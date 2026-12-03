ALTER TABLE "institutions" ADD COLUMN "grade_scale" jsonb;--> statement-breakpoint
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_grade_scale_shape" CHECK ("institutions"."grade_scale" IS NULL OR (jsonb_typeof("institutions"."grade_scale") = 'array' AND jsonb_array_length("institutions"."grade_scale") BETWEEN 2 AND 15));--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT UPDATE ("grade_scale") ON "institutions" TO ems_app;
  END IF;
END $$;
