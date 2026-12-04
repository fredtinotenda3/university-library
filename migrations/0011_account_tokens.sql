CREATE TABLE "account_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" varchar(10) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "account_tokens_purpose" CHECK ("account_tokens"."purpose" IN ('INVITE', 'RESET'))
);
--> statement-breakpoint
ALTER TABLE "guardian_links" DROP CONSTRAINT "guardian_links_revoke_pair";--> statement-breakpoint
ALTER TABLE "account_tokens" ADD CONSTRAINT "account_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_tokens_user_idx" ON "account_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_revoke_pair" CHECK ("guardian_links"."revoked_by" IS NULL OR "guardian_links"."revoked_at" IS NOT NULL);
-- Tokens are inserted and consumed (used_at) by the application, never edited otherwise or deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT SELECT, INSERT ON "account_tokens" TO ems_app;
    GRANT UPDATE ("used_at") ON "account_tokens" TO ems_app;
  END IF;
END $$;
