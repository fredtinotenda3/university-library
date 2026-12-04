CREATE TABLE "announcement_reads" (
	"institution_id" uuid NOT NULL,
	"announcement_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcement_reads_pk" PRIMARY KEY("announcement_id","membership_id")
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"class_id" uuid,
	"title" varchar(150) NOT NULL,
	"body" text NOT NULL,
	"author_membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	CONSTRAINT "announcements_institution_id_key" UNIQUE("institution_id","id"),
	CONSTRAINT "announcements_title_len" CHECK (char_length(btrim("announcements"."title")) >= 2),
	CONSTRAINT "announcements_body_len" CHECK (char_length(btrim("announcements"."body")) BETWEEN 1 AND 5000)
);
--> statement-breakpoint
ALTER TABLE "announcement_reads" ADD CONSTRAINT "announcement_reads_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_reads" ADD CONSTRAINT "announcement_reads_announcement_fk" FOREIGN KEY ("institution_id","announcement_id") REFERENCES "public"."announcements"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_reads" ADD CONSTRAINT "announcement_reads_membership_fk" FOREIGN KEY ("institution_id","membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_archived_by_users_id_fk" FOREIGN KEY ("archived_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_class_fk" FOREIGN KEY ("institution_id","class_id") REFERENCES "public"."classes"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_author_fk" FOREIGN KEY ("institution_id","author_membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcement_reads_member_idx" ON "announcement_reads" USING btree ("institution_id","membership_id");--> statement-breakpoint
CREATE INDEX "announcements_feed_idx" ON "announcements" USING btree ("institution_id","created_at");--> statement-breakpoint
CREATE INDEX "announcements_class_idx" ON "announcements" USING btree ("institution_id","class_id");
-- Row level security, same model as every tenant table.
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "announcements" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "announcements" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

ALTER TABLE "announcement_reads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "announcement_reads" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "announcement_reads" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

-- Notices are archived, never edited or deleted: the application role may only change the archive columns.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT SELECT, INSERT ON "announcements", "announcement_reads" TO ems_app;
    GRANT UPDATE ("archived_at", "archived_by") ON "announcements" TO ems_app;
  END IF;
END $$;
