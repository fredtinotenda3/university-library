CREATE TYPE "public"."assessment_kind" AS ENUM('TEST', 'EXAM', 'ASSIGNMENT');--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"title" varchar(255) NOT NULL,
	"kind" "assessment_kind" DEFAULT 'TEST' NOT NULL,
	"max_score" numeric(6, 2) NOT NULL,
	"weight" integer DEFAULT 100 NOT NULL,
	"held_on" date,
	"is_published" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessments_institution_id_key" UNIQUE("institution_id","id"),
	CONSTRAINT "assessments_class_title_key" UNIQUE("class_id","title"),
	CONSTRAINT "assessments_max_score_range" CHECK ("assessments"."max_score" > 0 AND "assessments"."max_score" <= 1000),
	CONSTRAINT "assessments_weight_range" CHECK ("assessments"."weight" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"score" numeric(6, 2),
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marks_assessment_member_key" UNIQUE("assessment_id","membership_id"),
	CONSTRAINT "marks_score_non_negative" CHECK ("marks"."score" IS NULL OR "marks"."score" >= 0)
);
--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_class_fk" FOREIGN KEY ("institution_id","class_id") REFERENCES "public"."classes"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_assessment_fk" FOREIGN KEY ("institution_id","assessment_id") REFERENCES "public"."assessments"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_membership_fk" FOREIGN KEY ("institution_id","membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assessments_class_idx" ON "assessments" USING btree ("institution_id","class_id");--> statement-breakpoint
CREATE INDEX "marks_member_idx" ON "marks" USING btree ("institution_id","membership_id");--> statement-breakpoint

-- Row level security, same model as every tenant table.
ALTER TABLE "assessments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assessments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "assessments" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

ALTER TABLE "marks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "marks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "marks" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

-- A score can never exceed the assessment's maximum. A CHECK cannot look at another
-- table, so a trigger guards it for every writer, not just this application.
CREATE FUNCTION "marks_score_within_max"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE max_allowed numeric;
BEGIN
  IF NEW.score IS NULL THEN RETURN NEW; END IF;
  SELECT max_score INTO max_allowed FROM assessments
    WHERE institution_id = NEW.institution_id AND id = NEW.assessment_id;
  IF max_allowed IS NULL OR NEW.score > max_allowed THEN
    RAISE EXCEPTION 'marks_score_exceeds_max: score % is above the maximum %', NEW.score, max_allowed
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER "marks_score_within_max" BEFORE INSERT OR UPDATE OF "score" ON "marks"
  FOR EACH ROW EXECUTE FUNCTION "marks_score_within_max"();--> statement-breakpoint

-- No DELETE; marks are cleared (score NULL) and assessments are unpublished, not removed.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "assessments", "marks" TO ems_app;
  END IF;
END $$;
