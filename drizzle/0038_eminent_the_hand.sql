CREATE TABLE "customer_meter_payment_status_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"requested_by_user_id" uuid,
	"check_type" varchar(30) NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"receipt_number" varchar(100),
	"callback_token_hash" varchar(64),
	"conversation_id" varchar(100),
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"result_code" varchar(30),
	"result_description" text,
	"actual_amount" numeric(12, 2),
	"actual_phone" varchar(20),
	"provider_transaction_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "customer_meter_payment_status_checks_type_check" CHECK ("customer_meter_payment_status_checks"."check_type" in ('STK_QUERY', 'RECEIPT_LOOKUP')),
	CONSTRAINT "customer_meter_payment_status_checks_status_check" CHECK ("customer_meter_payment_status_checks"."status" in ('PENDING', 'COMPLETED', 'FAILED', 'UNCERTAIN')),
	CONSTRAINT "customer_meter_payment_status_checks_attempt_number_check" CHECK ("customer_meter_payment_status_checks"."attempt_number" > 0),
	CONSTRAINT "customer_meter_payment_status_checks_actual_amount_check" CHECK ("customer_meter_payment_status_checks"."actual_amount" is null or "customer_meter_payment_status_checks"."actual_amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "customer_meter_payment_status_checks" ADD CONSTRAINT "customer_meter_payment_status_checks_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_meter_payment_status_checks" ADD CONSTRAINT "customer_meter_payment_status_checks_payment_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."customer_meter_payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_meter_payment_status_checks_token_unique" ON "customer_meter_payment_status_checks" USING btree ("callback_token_hash") WHERE "customer_meter_payment_status_checks"."callback_token_hash" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_meter_payment_status_checks_conversation_unique" ON "customer_meter_payment_status_checks" USING btree ("conversation_id") WHERE "customer_meter_payment_status_checks"."conversation_id" is not null;--> statement-breakpoint
CREATE INDEX "customer_meter_payment_status_checks_payment_created_idx" ON "customer_meter_payment_status_checks" USING btree ("payment_id","created_at");--> statement-breakpoint
CREATE INDEX "customer_meter_payment_status_checks_type_status_created_idx" ON "customer_meter_payment_status_checks" USING btree ("check_type","status","created_at");