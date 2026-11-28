import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { customers } from "./customers";
import { meterReadings } from "./meter-readings";

export const customerNotifications = pgTable(
  "customer_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
    notificationType: varchar("notification_type", { length: 60 }).notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    message: text("message").notNull(),
    meterReadingId: uuid("meter_reading_id").notNull().references(() => meterReadings.id, { onDelete: "restrict" }),
    data: jsonb("data").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 100 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "customer_notifications_type_check",
      sql`${table.notificationType} = 'METER_READING_CORRECTION'`,
    ),
    index("customer_notifications_customer_created_idx")
      .on(table.customerId, table.createdAt),
  ],
);
