CREATE TABLE "guardian_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"guardian_membership_id" uuid NOT NULL,
	"student_membership_id" uuid NOT NULL,
	"relationship" varchar(10) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "guardian_links_not_self" CHECK ("guardian_links"."guardian_membership_id" <> "guardian_links"."student_membership_id"),
	CONSTRAINT "guardian_links_relationship" CHECK ("guardian_links"."relationship" IN ('MOTHER', 'FATHER', 'GUARDIAN', 'OTHER')),
	CONSTRAINT "guardian_links_revoke_pair" CHECK ("guardian_links"."revoked_by" IS NULL OR "guardian_links"."revoked_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_guardian_fk" FOREIGN KEY ("institution_id","guardian_membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_student_fk" FOREIGN KEY ("institution_id","student_membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "guardian_links_active_key" ON "guardian_links" USING btree ("institution_id","guardian_membership_id","student_membership_id") WHERE "guardian_links"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "guardian_links_guardian_idx" ON "guardian_links" USING btree ("institution_id","guardian_membership_id");--> statement-breakpoint
CREATE INDEX "guardian_links_student_idx" ON "guardian_links" USING btree ("institution_id","student_membership_id");
-- Row level security, same model as every tenant table.
ALTER TABLE "guardian_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "guardian_links" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "guardian_links" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

-- Links are revoked, never edited or deleted: the application role may only set the revoke columns.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT SELECT, INSERT ON "guardian_links" TO ems_app;
    GRANT UPDATE ("revoked_at", "revoked_by") ON "guardian_links" TO ems_app;
  END IF;
END $$;
