import { sql } from "drizzle-orm";
import { check, numeric, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { customerMeterAccounts } from "./customer-meter-accounts";
import { users } from "./users";
import { customerMeterPayments } from "./customer-meter-payments";
import { customerAccountCreditTransfers } from "./customer-account-credit-transfers";
import { customerMeterBillings } from "./customer-meter-billings";
import { meterReadings } from "./meter-readings";

export const customerAccountCreditEntries = pgTable(
  "customer_account_credit_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerMeterAccountId: uuid("customer_meter_account_id").notNull()
      .references(() => customerMeterAccounts.id, { onDelete: "restrict" }),
    entryType: varchar("entry_type", { length: 40 }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    paymentId: uuid("payment_id").references(() => customerMeterPayments.id, { onDelete: "restrict" }),
    transferId: uuid("transfer_id").references(() => customerAccountCreditTransfers.id, { onDelete: "restrict" }),
    meterReadingId: uuid("meter_reading_id").references(() => meterReadings.id, { onDelete: "restrict" }),
    billingId: uuid("billing_id").references(() => customerMeterBillings.id, { onDelete: "restrict" }),
    idempotencyKey: varchar("idempotency_key", { length: 100 }).notNull().unique(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "customer_account_credit_entries_type_check",
      sql`${table.entryType} in ('PAYMENT_CREDIT','ALLOCATION','TRANSFER_IN','TRANSFER_OUT','REVERSAL','METER_READING_ADJUSTMENT')`,
    ),
    check(
      "customer_account_credit_entries_amount_check",
      sql`${table.amount} <> 0`,
    ),
    check(
      "customer_account_credit_entries_reading_adjustment_refs_check",
      sql`(${table.entryType} = 'METER_READING_ADJUSTMENT' AND ${table.meterReadingId} IS NOT NULL AND ${table.billingId} IS NOT NULL) OR (${table.entryType} <> 'METER_READING_ADJUSTMENT' AND ${table.meterReadingId} IS NULL AND ${table.billingId} IS NULL)`,
    ),
  ],
);
