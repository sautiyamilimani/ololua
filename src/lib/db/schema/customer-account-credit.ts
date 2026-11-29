import { sql } from "drizzle-orm";
import { check, foreignKey, numeric, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { customerMeterAccounts } from "./customer-meter-accounts";
import { meterAssignments } from "./meter-assignments";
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
    creditScope: varchar("credit_scope", { length: 24 }).notNull()
      .default("METER_ASSIGNMENT"),
    entryType: varchar("entry_type", { length: 40 }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    paymentId: uuid("payment_id"),
    transferId: uuid("transfer_id").references(() => customerAccountCreditTransfers.id, { onDelete: "restrict" }),
    meterReadingId: uuid("meter_reading_id"),
    billingId: uuid("billing_id"),
    meterAssignmentId: uuid("meter_assignment_id"),
    idempotencyKey: varchar("idempotency_key", { length: 100 }).notNull().unique(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "customer_account_credit_entries_payment_account_fk",
      columns: [table.paymentId, table.customerMeterAccountId],
      foreignColumns: [
        customerMeterPayments.id,
        customerMeterPayments.customerMeterAccountId,
      ],
    }).onDelete("restrict"),
    foreignKey({
      name: "customer_account_credit_entries_meter_account_fk",
      columns: [table.meterAssignmentId, table.customerMeterAccountId],
      foreignColumns: [
        meterAssignments.id,
        meterAssignments.customerMeterAccountId,
      ],
    }).onDelete("restrict"),
    foreignKey({
      name: "customer_account_credit_entries_billing_reading_account_fk",
      columns: [
        table.billingId,
        table.meterReadingId,
        table.customerMeterAccountId,
      ],
      foreignColumns: [
        customerMeterBillings.id,
        customerMeterBillings.meterReadingId,
        customerMeterBillings.customerMeterAccountId,
      ],
    }).onDelete("restrict"),
    foreignKey({
      name: "customer_account_credit_entries_reading_assignment_fk",
      columns: [table.meterReadingId, table.meterAssignmentId],
      foreignColumns: [meterReadings.id, meterReadings.meterAssignmentId],
    }).onDelete("restrict"),
    check(
      "customer_account_credit_entries_scope_check",
      sql`${table.creditScope} IN ('ACCOUNT_LEGACY','METER_ASSIGNMENT')`,
    ),
    check(
      "customer_account_credit_entries_scope_assignment_check",
      sql`(${table.creditScope} = 'ACCOUNT_LEGACY' AND ${table.meterAssignmentId} IS NULL) OR (${table.creditScope} = 'METER_ASSIGNMENT' AND ${table.meterAssignmentId} IS NOT NULL)`,
    ),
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
      sql`(${table.entryType} IN ('METER_READING_ADJUSTMENT','ALLOCATION') AND ${table.meterReadingId} IS NOT NULL AND ${table.billingId} IS NOT NULL) OR (${table.entryType} NOT IN ('METER_READING_ADJUSTMENT','ALLOCATION') AND ${table.meterReadingId} IS NULL AND ${table.billingId} IS NULL)`,
    ),
    check(
      "customer_account_credit_entries_type_refs_check",
      sql`(${table.entryType} IN ('PAYMENT_CREDIT','REVERSAL') AND ${table.paymentId} IS NOT NULL AND ${table.transferId} IS NULL) OR (${table.entryType} IN ('TRANSFER_IN','TRANSFER_OUT') AND ${table.paymentId} IS NULL AND ${table.transferId} IS NOT NULL) OR (${table.entryType} IN ('ALLOCATION','METER_READING_ADJUSTMENT') AND ${table.paymentId} IS NULL AND ${table.transferId} IS NULL)`,
    ),
    check(
      "customer_account_credit_entries_allocation_assignment_check",
      sql`${table.entryType} <> 'ALLOCATION' OR ${table.meterAssignmentId} IS NOT NULL`,
    ),
    check(
      "customer_account_credit_entries_amount_sign_check",
      sql`(${table.entryType} IN ('PAYMENT_CREDIT','REVERSAL','TRANSFER_IN') AND ${table.amount} > 0) OR (${table.entryType} IN ('TRANSFER_OUT','ALLOCATION') AND ${table.amount} < 0) OR ${table.entryType} = 'METER_READING_ADJUSTMENT'`,
    ),
  ],
);
