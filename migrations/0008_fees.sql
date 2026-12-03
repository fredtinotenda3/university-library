CREATE TABLE "fee_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"class_id" uuid,
	"title" varchar(120) NOT NULL,
	"currency" varchar(3) NOT NULL,
	"amount_cents" integer NOT NULL,
	"due_date" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" varchar(255),
	CONSTRAINT "fee_charges_currency" CHECK ("fee_charges"."currency" IN ('USD', 'ZWG')),
	CONSTRAINT "fee_charges_amount_range" CHECK ("fee_charges"."amount_cents" BETWEEN 1 AND 1000000000),
	CONSTRAINT "fee_charges_void_pair" CHECK (("fee_charges"."voided_at" IS NULL) = ("fee_charges"."void_reason" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "fee_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"receipt_number" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"amount_cents" integer NOT NULL,
	"method" varchar(10) NOT NULL,
	"reference" varchar(80),
	"received_on" date NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" varchar(255),
	CONSTRAINT "fee_payments_receipt_key" UNIQUE("institution_id","receipt_number"),
	CONSTRAINT "fee_payments_currency" CHECK ("fee_payments"."currency" IN ('USD', 'ZWG')),
	CONSTRAINT "fee_payments_method" CHECK ("fee_payments"."method" IN ('CASH', 'ECOCASH', 'BANK', 'CARD', 'OTHER')),
	CONSTRAINT "fee_payments_amount_range" CHECK ("fee_payments"."amount_cents" BETWEEN 1 AND 1000000000),
	CONSTRAINT "fee_payments_void_pair" CHECK (("fee_payments"."voided_at" IS NULL) = ("fee_payments"."void_reason" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "fee_charges" ADD CONSTRAINT "fee_charges_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_charges" ADD CONSTRAINT "fee_charges_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_charges" ADD CONSTRAINT "fee_charges_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_charges" ADD CONSTRAINT "fee_charges_membership_fk" FOREIGN KEY ("institution_id","membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_charges" ADD CONSTRAINT "fee_charges_class_fk" FOREIGN KEY ("institution_id","class_id") REFERENCES "public"."classes"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_membership_fk" FOREIGN KEY ("institution_id","membership_id") REFERENCES "public"."memberships"("institution_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fee_charges_class_item_key" ON "fee_charges" USING btree ("institution_id","class_id","membership_id","title") WHERE "fee_charges"."class_id" IS NOT NULL AND "fee_charges"."voided_at" IS NULL;--> statement-breakpoint
CREATE INDEX "fee_charges_member_idx" ON "fee_charges" USING btree ("institution_id","membership_id");--> statement-breakpoint
CREATE INDEX "fee_payments_member_idx" ON "fee_payments" USING btree ("institution_id","membership_id");
-- Row level security, same model as every tenant table.
ALTER TABLE "fee_charges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fee_charges" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "fee_charges" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

ALTER TABLE "fee_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fee_payments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "fee_payments" FOR ALL
  USING ("institution_id" = app_current_institution())
  WITH CHECK ("institution_id" = app_current_institution());--> statement-breakpoint

-- Money records are append-only: the only permitted change is voiding a row once
-- (voided_at / voided_by / void_reason). Guarded in the database so no writer can rewrite history.
CREATE FUNCTION "fee_rows_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'fee_row_immutable: a voided record cannot be changed';
  END IF;
  IF (to_jsonb(NEW) - 'voided_at' - 'voided_by' - 'void_reason')
     IS DISTINCT FROM (to_jsonb(OLD) - 'voided_at' - 'voided_by' - 'void_reason') THEN
    RAISE EXCEPTION 'fee_row_immutable: amounts and details cannot be edited, void the record instead';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "fee_charges_immutable" BEFORE UPDATE ON "fee_charges"
  FOR EACH ROW EXECUTE FUNCTION "fee_rows_immutable"();--> statement-breakpoint
CREATE TRIGGER "fee_payments_immutable" BEFORE UPDATE ON "fee_payments"
  FOR EACH ROW EXECUTE FUNCTION "fee_rows_immutable"();--> statement-breakpoint

-- No DELETE for the application role.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ems_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "fee_charges", "fee_payments" TO ems_app;
  END IF;
END $$;
