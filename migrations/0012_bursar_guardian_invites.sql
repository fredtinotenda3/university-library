ALTER TYPE "public"."membership_role" ADD VALUE 'BURSAR';--> statement-breakpoint
CREATE TABLE "guardian_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"student_membership_id" uuid NOT NULL,
	"email" text NOT NULL,
	"relationship" varchar(10) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "guardian_invites_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "guardian_invites_relationship" CHECK ("guardian_invites"."relationship" IN ('MOTHER', 'FATHER', 'GUARDIAN', 'OTHER')),
	CONSTRAINT "guardian_invites_one_outcome" CHECK ("guardian_invites"."accepted_at" IS NULL OR "guardian_invites"."revoked_at" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "guardian_invites" ADD CONSTRAINT "guardian_invites_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_invites" ADD CONSTRAINT "guardian_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_invites" ADD CONSTRAINT "guardian_invites_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_invites" ADD CONSTRAINT "guardian_invites_student_fk" FOREIGN KEY ("institution_id","student_membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guardian_invites_student_idx" ON "guardian_invites" USING btree ("institution_id","student_membership_id");
ALTER TABLE "guardian_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "guardian_invites" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "guardian_invites" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

-- Invitations are only ever accepted or revoked: nothing else may change and nothing is deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT SELECT, INSERT ON "guardian_invites" TO ems_app;
    GRANT UPDATE ("accepted_at", "accepted_by", "revoked_at") ON "guardian_invites" TO ems_app;
  END IF;
END $$;
