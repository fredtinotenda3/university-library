-- =============================================================================
-- 0002  Multi-institution tenancy, data integrity and row level security
--
-- Strategy: expand -> backfill -> constrain. Nothing is dropped except columns
-- constraints that are provably redundant. Legacy user columns (role, status,
-- university_id, university_card) are kept until a later "contract" migration.
--
-- drizzle-orm runs every pending migration in ONE transaction, so a failure in
-- any statement below (for example the pre-flight check) rolls everything back.
-- =============================================================================

CREATE TYPE "public"."institution_type" AS ENUM('HIGH_SCHOOL', 'COLLEGE', 'UNIVERSITY');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('MEMBER', 'LIBRARIAN', 'ADMIN');--> statement-breakpoint

CREATE TABLE "institutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(63) NOT NULL,
	"name" varchar(255) NOT NULL,
	"type" "institution_type" DEFAULT 'UNIVERSITY' NOT NULL,
	"timezone" varchar(64) DEFAULT 'Africa/Harare' NOT NULL,
	"loan_days" integer DEFAULT 7 NOT NULL,
	"max_active_loans" integer DEFAULT 5 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "institutions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "institutions_loan_days_range" CHECK ("institutions"."loan_days" BETWEEN 1 AND 120),
	CONSTRAINT "institutions_max_loans_range" CHECK ("institutions"."max_active_loans" BETWEEN 1 AND 50),
	CONSTRAINT "institutions_slug_format" CHECK ("institutions"."slug" ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$')
);--> statement-breakpoint

CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"institution_id" uuid NOT NULL,
	"role" "membership_role" DEFAULT 'MEMBER' NOT NULL,
	"status" "status" DEFAULT 'PENDING' NOT NULL,
	"member_number" varchar(64) NOT NULL,
	"id_document_path" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_user_institution_key" UNIQUE("user_id","institution_id"),
	CONSTRAINT "memberships_institution_number_key" UNIQUE("institution_id","member_number")
);--> statement-breakpoint

CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"action" varchar(64) NOT NULL,
	"entity_type" varchar(64) NOT NULL,
	"entity_id" uuid,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Pre-flight: refuse to migrate data that would violate the new invariants.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "borrow_records"
    WHERE "status" = 'BORROWED'
    GROUP BY "user_id", "book_id"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Migration 0002 aborted: duplicate active loans exist. Find them with: SELECT user_id, book_id, count(*) FROM borrow_records WHERE status = ''BORROWED'' GROUP BY 1, 2 HAVING count(*) > 1; then return or delete the extra rows and re-run.';
  END IF;
END $$;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Default institution that adopts every existing row. Rename it afterwards:
--   UPDATE institutions SET name = 'Your Institution', slug = 'your-slug' WHERE slug = 'default';
-- ---------------------------------------------------------------------------
INSERT INTO "institutions" ("slug", "name", "type")
VALUES ('default', 'Default Institution', 'UNIVERSITY')
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint

-- Replace the single-column book FK (it depends on the redundant books_id_unique
-- index, so it has to go first) with the composite tenant-safe FK added below.
ALTER TABLE "borrow_records" DROP CONSTRAINT IF EXISTS "borrow_records_book_id_books_id_fk";--> statement-breakpoint
ALTER TABLE "books" DROP CONSTRAINT IF EXISTS "books_id_unique";--> statement-breakpoint
ALTER TABLE "borrow_records" DROP CONSTRAINT IF EXISTS "borrow_records_id_unique";--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Expand: add institution_id as NULLable, backfill, then enforce NOT NULL.
-- ---------------------------------------------------------------------------
ALTER TABLE "books" ADD COLUMN "institution_id" uuid;--> statement-breakpoint
ALTER TABLE "borrow_records" ADD COLUMN "institution_id" uuid;--> statement-breakpoint

UPDATE "books" SET "institution_id" = (SELECT "id" FROM "institutions" WHERE "slug" = 'default');--> statement-breakpoint
UPDATE "borrow_records" SET "institution_id" = (SELECT "id" FROM "institutions" WHERE "slug" = 'default');--> statement-breakpoint

ALTER TABLE "books" ALTER COLUMN "institution_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "borrow_records" ALTER COLUMN "institution_id" SET NOT NULL;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Memberships: every existing user becomes a member of the default institution
-- carrying over role, approval status, institution number and ID document.
-- ---------------------------------------------------------------------------
INSERT INTO "memberships" ("user_id", "institution_id", "role", "status", "member_number", "id_document_path", "created_at")
SELECT
  u."id",
  i."id",
  CASE WHEN u."role" = 'ADMIN' THEN 'ADMIN'::"membership_role" ELSE 'MEMBER'::"membership_role" END,
  COALESCE(u."status", 'PENDING'),
  COALESCE(u."university_id"::text, u."id"::text),
  u."university_card",
  COALESCE(u."created_at", now())
FROM "users" u
CROSS JOIN "institutions" i
WHERE i."slug" = 'default';--> statement-breakpoint

ALTER TABLE "users" ALTER COLUMN "university_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "university_card" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_university_id_unique";--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Repair data produced by the old non-atomic borrow flow.
-- ---------------------------------------------------------------------------
UPDATE "books" b
SET "available_copies" = GREATEST(0, LEAST(b."total_copies", b."total_copies" - COALESCE((
  SELECT count(*) FROM "borrow_records" r WHERE r."book_id" = b."id" AND r."status" = 'BORROWED'
), 0)));--> statement-breakpoint

UPDATE "borrow_records" SET "return_date" = COALESCE("return_date", CURRENT_DATE) WHERE "status" = 'RETURNED';--> statement-breakpoint
UPDATE "borrow_records" SET "return_date" = NULL WHERE "status" = 'BORROWED';--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Constraints and indexes
-- ---------------------------------------------------------------------------
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "borrow_records" ADD CONSTRAINT "borrow_records_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_institution_id_key" UNIQUE("institution_id","id");--> statement-breakpoint
ALTER TABLE "borrow_records" ADD CONSTRAINT "borrow_records_book_fk" FOREIGN KEY ("institution_id","book_id") REFERENCES "public"."books"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_copies_consistent" CHECK ("books"."total_copies" >= 0 AND "books"."available_copies" >= 0 AND "books"."available_copies" <= "books"."total_copies");--> statement-breakpoint
ALTER TABLE "borrow_records" ADD CONSTRAINT "borrow_records_return_consistent" CHECK (("borrow_records"."status" = 'RETURNED') = ("borrow_records"."return_date" IS NOT NULL));--> statement-breakpoint

CREATE INDEX "audit_logs_institution_created_idx" ON "audit_logs" USING btree ("institution_id","created_at");--> statement-breakpoint
CREATE INDEX "memberships_institution_status_idx" ON "memberships" USING btree ("institution_id","status");--> statement-breakpoint
CREATE INDEX "books_institution_created_idx" ON "books" USING btree ("institution_id","created_at");--> statement-breakpoint
CREATE INDEX "books_institution_genre_idx" ON "books" USING btree ("institution_id","genre");--> statement-breakpoint
CREATE UNIQUE INDEX "borrow_records_one_active_loan_idx" ON "borrow_records" USING btree ("institution_id","user_id","book_id") WHERE "borrow_records"."status" = 'BORROWED';--> statement-breakpoint
CREATE INDEX "borrow_records_user_idx" ON "borrow_records" USING btree ("institution_id","user_id","status");--> statement-breakpoint
CREATE INDEX "borrow_records_status_due_idx" ON "borrow_records" USING btree ("institution_id","status","due_date");--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Row level security.
--
-- The application sets two transaction-local settings on every request:
--   app.institution_id  the tenant the request is acting in
--   app.user_id         the authenticated person
-- Policies fail CLOSED: with no setting the NULLIF yields NULL, NULL = x is
-- never true, and zero rows are visible or writable.
--
-- FORCE makes the policies apply to the table owner too. Roles with BYPASSRLS
-- (the default Neon owner) still bypass them, which is why the application must
-- connect as the restricted `ems_app` role (see scripts/sql/create-app-role.sql).
-- ---------------------------------------------------------------------------
CREATE FUNCTION "app_current_institution"() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.institution_id', true), '')::uuid $$;--> statement-breakpoint

CREATE FUNCTION "app_current_user"() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;--> statement-breakpoint

ALTER TABLE "books" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "books" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "books" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

ALTER TABLE "borrow_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "borrow_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "borrow_records" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "audit_logs" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memberships" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "memberships" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint
-- A person may always read their own memberships (needed at sign-in, before a
-- tenant has been chosen). Read-only: writes still require the tenant policy.
CREATE POLICY "self_read" ON "memberships" FOR SELECT
  USING ("user_id" = app_current_user());--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Least privilege for the application role, when it already exists.
-- (scripts/sql/create-app-role.sql creates it and re-applies these grants.)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT USAGE ON SCHEMA public TO ems_app;
    GRANT SELECT ON "institutions" TO ems_app;
    GRANT SELECT, INSERT, UPDATE ON "users", "memberships", "books", "borrow_records" TO ems_app;
    GRANT SELECT, INSERT ON "audit_logs" TO ems_app;
    GRANT EXECUTE ON FUNCTION "app_current_institution"(), "app_current_user"() TO ems_app;
  END IF;
END $$;
