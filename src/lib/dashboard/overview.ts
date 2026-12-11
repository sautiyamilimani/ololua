import { and, count, eq, gte, isNull, lt, notInArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customers,
  meterAssignments,
  meterReadings,
  meters,
} from "@/lib/db/schema";
import { getInvoiceRegisterSummary } from "@/lib/meter-billings/query";
import { getNairobiMonthWindow } from "@/lib/meter-readings/state";

export type AdminDashboardSummary = {
  activeCustomerCount: number;
  monthlyConsumption: string;
  outstandingInvoiceAmount: string;
  availableMeterCount: number;
};

export async function getAdminDashboardSummary(): Promise<AdminDashboardSummary> {
  const monthWindow = getNairobiMonthWindow(new Date());
  const activeAssignments = db
    .select({ meterId: meterAssignments.meterId })
    .from(meterAssignments)
    .where(isNull(meterAssignments.removedAt));

  const [
    activeCustomers,
    consumption,
    invoiceSummary,
    availableMeters,
  ] = await Promise.all([
    db
      .select({ value: count() })
      .from(customers)
      .where(and(eq(customers.status, "active"), eq(customers.isTrashed, false))),
    db
      .select({
        value: sql<string>`COALESCE(SUM(${meterReadings.consumption}), 0)::text`,
      })
      .from(meterReadings)
      .where(
        and(
          gte(meterReadings.readingAt, monthWindow.start),
          lt(meterReadings.readingAt, monthWindow.end),
        ),
      ),
    getInvoiceRegisterSummary(),
    db
      .select({ value: count() })
      .from(meters)
      .where(
        and(
          eq(meters.status, "ACTIVE"),
          notInArray(meters.id, activeAssignments),
        ),
      ),
  ]);

  return {
    activeCustomerCount: activeCustomers[0]?.value ?? 0,
    monthlyConsumption: consumption[0]?.value ?? "0",
    outstandingInvoiceAmount: invoiceSummary.remainingAmount,
    availableMeterCount: availableMeters[0]?.value ?? 0,
  };
}
