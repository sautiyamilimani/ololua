CREATE TABLE "customer_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"notification_type" varchar(60) NOT NULL,
	"title" varchar(160) NOT NULL,
	"message" text NOT NULL,
	"meter_reading_id" uuid NOT NULL,
	"data" jsonb NOT NULL,
	"idempotency_key" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_notifications_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "customer_notifications_type_check" CHECK ("customer_notifications"."notification_type" = 'METER_READING_CORRECTION')
);
--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" DROP CONSTRAINT "customer_account_credit_entries_type_check";--> statement-breakpoint
ALTER TABLE "meter_readings" ADD COLUMN "reading_month" date GENERATED ALWAYS AS ((date_trunc('month', "reading_at" AT TIME ZONE 'Africa/Nairobi'))::date) STORED;--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" ADD COLUMN "meter_reading_id" uuid;--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" ADD COLUMN "billing_id" uuid;--> statement-breakpoint
ALTER TABLE "customer_notifications" ADD CONSTRAINT "customer_notifications_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_notifications" ADD CONSTRAINT "customer_notifications_meter_reading_id_meter_readings_id_fk" FOREIGN KEY ("meter_reading_id") REFERENCES "public"."meter_readings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_notifications_customer_created_idx" ON "customer_notifications" USING btree ("customer_id","created_at");--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" ADD CONSTRAINT "customer_account_credit_entries_meter_reading_id_meter_readings_id_fk" FOREIGN KEY ("meter_reading_id") REFERENCES "public"."meter_readings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" ADD CONSTRAINT "customer_account_credit_entries_billing_id_customer_meter_billings_id_fk" FOREIGN KEY ("billing_id") REFERENCES "public"."customer_meter_billings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meter_readings_assignment_month_unique" ON "meter_readings" USING btree ("meter_assignment_id","reading_month");--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" ADD CONSTRAINT "customer_account_credit_entries_reading_adjustment_refs_check" CHECK (("customer_account_credit_entries"."entry_type" = 'METER_READING_ADJUSTMENT' AND "customer_account_credit_entries"."meter_reading_id" IS NOT NULL AND "customer_account_credit_entries"."billing_id" IS NOT NULL) OR ("customer_account_credit_entries"."entry_type" <> 'METER_READING_ADJUSTMENT' AND "customer_account_credit_entries"."meter_reading_id" IS NULL AND "customer_account_credit_entries"."billing_id" IS NULL));--> statement-breakpoint
ALTER TABLE "customer_account_credit_entries" ADD CONSTRAINT "customer_account_credit_entries_type_check" CHECK ("customer_account_credit_entries"."entry_type" in ('PAYMENT_CREDIT','ALLOCATION','TRANSFER_IN','TRANSFER_OUT','REVERSAL','METER_READING_ADJUSTMENT'));