import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { customerMeterPayments } from "./customer-meter-payments";
import { users } from "./users";

export const customerMeterPaymentStatusChecks = pgTable(
  "customer_meter_payment_status_checks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    paymentId: uuid("payment_id").notNull(),
    requestedByUserId: uuid("requested_by_user_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    checkType: varchar("check_type", { length: 30 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("PENDING"),
    receiptNumber: varchar("receipt_number", { length: 100 }),
    callbackTokenHash: varchar("callback_token_hash", { length: 64 }),
    conversationId: varchar("conversation_id", { length: 100 }),
    attemptNumber: integer("attempt_number").notNull().default(1),
    resultCode: varchar("result_code", { length: 30 }),
    resultDescription: text("result_description"),
    actualAmount: numeric("actual_amount", { precision: 12, scale: 2 }),
    actualPhone: varchar("actual_phone", { length: 20 }),
    providerTransactionAt: timestamp("provider_transaction_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.paymentId],
      foreignColumns: [customerMeterPayments.id],
      name: "customer_meter_payment_status_checks_payment_fk",
    }).onDelete("restrict"),
    uniqueIndex("customer_meter_payment_status_checks_token_unique")
      .on(table.callbackTokenHash)
      .where(sql`${table.callbackTokenHash} is not null`),
    uniqueIndex("customer_meter_payment_status_checks_conversation_unique")
      .on(table.conversationId)
      .where(sql`${table.conversationId} is not null`),
    index("customer_meter_payment_status_checks_payment_created_idx").on(
      table.paymentId,
      table.createdAt,
    ),
    index("customer_meter_payment_status_checks_type_status_created_idx").on(
      table.checkType,
      table.status,
      table.createdAt,
    ),
    check(
      "customer_meter_payment_status_checks_type_check",
      sql`${table.checkType} in ('STK_QUERY', 'RECEIPT_LOOKUP')`,
    ),
    check(
      "customer_meter_payment_status_checks_status_check",
      sql`${table.status} in ('PENDING', 'COMPLETED', 'FAILED', 'UNCERTAIN')`,
    ),
    check(
      "customer_meter_payment_status_checks_attempt_number_check",
      sql`${table.attemptNumber} > 0`,
    ),
    check(
      "customer_meter_payment_status_checks_actual_amount_check",
      sql`${table.actualAmount} is null or ${table.actualAmount} > 0`,
    ),
  ],
);
