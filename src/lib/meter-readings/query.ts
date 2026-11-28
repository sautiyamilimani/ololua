import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerMeterAccounts,
  customerMeterBillings,
  customerAccountCreditEntries,
  customers,
  meterAssignments,
  meterReadings,
  meters,
  serviceVariants,
  users,
} from "@/lib/db/schema";
import { getNairobiMonthWindow, isWithinNairobiMonth } from "./state";

export type MeterReadingListItem = {
  id: string;
  meterAssignmentId: string;
  meterId: string;
  meterSerialNumber: string;
  accountId: string;
  accountNumber: string;
  customerId: string;
  customerName: string;
  serviceVariantName: string;
  locationDescription: string | null;
  readingAt: string;
  previousReading: string;
  currentReading: string;
  consumption: string;
  unusualConsumptionFlag: boolean;
  notes: string | null;
  submittedByName: string | null;
  createdAt: string;
  invoice: {
    id: string;
    invoiceNumber: string;
    tariffRate: string;
    totalAmount: string;
    dueDate: string;
    status: string;
  } | null;
  balanceAdjustment: string;
};

export type SubmittableMeterAssignment = {
  assignmentId: string;
  meterId: string;
  meterSerialNumber: string;
  accountId: string;
  accountNumber: string;
  customerId: string;
  customerName: string;
  serviceVariantName: string;
  locationDescription: string | null;
  baselineReading: string;
  latestReadingAt: string | null;
  assignedAt: string;
};

export type ListMeterReadingsOptions = {
  search?: string;
  assignmentId?: string;
  unusualOnly?: boolean;
  limit?: number;
};

export async function listMeterReadings(
  options: ListMeterReadingsOptions = {},
): Promise<MeterReadingListItem[]> {
  const searchTerm = options.search?.trim().slice(0, 100) ?? "";
  const escapedSearch = searchTerm.replace(/[\\%_]/gu, "\\$&");
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);

  const conditions: SQL[] = [eq(customers.isTrashed, false)];
  if (escapedSearch) {
    const searchCondition = or(
      ilike(meters.serialNumber, `%${escapedSearch}%`),
      ilike(customers.fullName, `%${escapedSearch}%`),
      ilike(customerMeterAccounts.accountNumber, `%${escapedSearch}%`),
      ilike(customerMeterBillings.invoiceNumber, `%${escapedSearch}%`),
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }
  if (options.assignmentId) {
    conditions.push(eq(meterReadings.meterAssignmentId, options.assignmentId));
  }
  if (options.unusualOnly) {
    conditions.push(eq(meterReadings.unusualConsumptionFlag, true));
  }

  const rows = await db
    .select({
      id: meterReadings.id,
      meterAssignmentId: meterReadings.meterAssignmentId,
      meterId: meters.id,
      meterSerialNumber: meters.serialNumber,
      accountId: customerMeterAccounts.id,
      accountNumber: customerMeterAccounts.accountNumber,
      customerId: customers.id,
      customerName: customers.fullName,
      serviceVariantName: serviceVariants.variantName,
      locationDescription: meterAssignments.locationDescription,
      readingAt: meterReadings.readingAt,
      previousReading: meterReadings.previousReading,
      currentReading: meterReadings.currentReading,
      consumption: meterReadings.consumption,
      unusualConsumptionFlag: meterReadings.unusualConsumptionFlag,
      notes: meterReadings.notes,
      submittedByName: users.fullName,
      createdAt: meterReadings.createdAt,
      invoiceId: customerMeterBillings.id,
      invoiceNumber: customerMeterBillings.invoiceNumber,
      tariffRate: customerMeterBillings.tariffRate,
      totalAmount: customerMeterBillings.totalAmount,
      dueDate: customerMeterBillings.dueDate,
      invoiceStatus: customerMeterBillings.status,
    })
    .from(meterReadings)
    .innerJoin(
      meterAssignments,
      eq(meterReadings.meterAssignmentId, meterAssignments.id),
    )
    .innerJoin(meters, eq(meterAssignments.meterId, meters.id))
    .innerJoin(
      customerMeterAccounts,
      eq(meterAssignments.customerMeterAccountId, customerMeterAccounts.id),
    )
    .innerJoin(customers, eq(customerMeterAccounts.customerId, customers.id))
    .innerJoin(
      serviceVariants,
      eq(customerMeterAccounts.serviceVariantId, serviceVariants.id),
    )
    .leftJoin(
      customerMeterBillings,
      eq(customerMeterBillings.meterReadingId, meterReadings.id),
    )
    .leftJoin(users, eq(meterReadings.submittedBy, users.id))
    .where(and(...conditions))
    .orderBy(desc(meterReadings.readingAt), desc(meterReadings.createdAt))
    .limit(limit);

  const correctionAdjustments =
    rows.length === 0
      ? []
      : await db
          .select({
            meterReadingId: customerAccountCreditEntries.meterReadingId,
            balanceAdjustment: sql<string>`COALESCE(-SUM(${customerAccountCreditEntries.amount}), 0)::text`,
          })
          .from(customerAccountCreditEntries)
          .where(
            and(
              inArray(
                customerAccountCreditEntries.meterReadingId,
                rows.map((row) => row.id),
              ),
              eq(
                customerAccountCreditEntries.entryType,
                "METER_READING_ADJUSTMENT",
              ),
            ),
          )
          .groupBy(customerAccountCreditEntries.meterReadingId);
  const adjustmentByReadingId = new Map(
    correctionAdjustments.map((row) => [
      row.meterReadingId,
      row.balanceAdjustment,
    ]),
  );

  return rows.map((row) => ({
    id: row.id,
    meterAssignmentId: row.meterAssignmentId,
    meterId: row.meterId,
    meterSerialNumber: row.meterSerialNumber,
    accountId: row.accountId,
    accountNumber: row.accountNumber,
    customerId: row.customerId,
    customerName: row.customerName,
    serviceVariantName: row.serviceVariantName,
    locationDescription: row.locationDescription,
    readingAt: row.readingAt.toISOString(),
    previousReading: row.previousReading,
    currentReading: row.currentReading,
    consumption: row.consumption,
    unusualConsumptionFlag: row.unusualConsumptionFlag,
    notes: row.notes,
    submittedByName: row.submittedByName,
    createdAt: row.createdAt.toISOString(),
    invoice:
      row.invoiceId &&
      row.invoiceNumber &&
      row.tariffRate &&
      row.totalAmount &&
      row.dueDate &&
      row.invoiceStatus
        ? {
            id: row.invoiceId,
            invoiceNumber: row.invoiceNumber,
            tariffRate: row.tariffRate,
            totalAmount: row.totalAmount,
            dueDate: row.dueDate,
            status: row.invoiceStatus,
          }
        : null,
    balanceAdjustment: adjustmentByReadingId.get(row.id) ?? "0.00",
  }));
}

export async function listSubmittableAssignments(): Promise<
  SubmittableMeterAssignment[]
> {
  const activeRows = await db
    .select({
      assignmentId: meterAssignments.id,
      meterId: meters.id,
      meterSerialNumber: meters.serialNumber,
      accountId: customerMeterAccounts.id,
      accountNumber: customerMeterAccounts.accountNumber,
      customerId: customers.id,
      customerName: customers.fullName,
      serviceVariantName: serviceVariants.variantName,
      locationDescription: meterAssignments.locationDescription,
      initialReading: meterAssignments.initialReading,
      assignedAt: meterAssignments.assignedAt,
    })
    .from(meterAssignments)
    .innerJoin(meters, eq(meterAssignments.meterId, meters.id))
    .innerJoin(
      customerMeterAccounts,
      eq(meterAssignments.customerMeterAccountId, customerMeterAccounts.id),
    )
    .innerJoin(customers, eq(customerMeterAccounts.customerId, customers.id))
    .innerJoin(
      serviceVariants,
      eq(customerMeterAccounts.serviceVariantId, serviceVariants.id),
    )
    .where(
      and(
        isNull(meterAssignments.removedAt),
        eq(meters.status, "ACTIVE"),
        eq(customerMeterAccounts.status, "ACTIVE"),
        eq(customers.isTrashed, false),
      ),
    )
    .orderBy(asc(meters.serialNumber), asc(customerMeterAccounts.accountNumber));

  if (activeRows.length === 0) {
    return [];
  }

  const latestReadings = await db
    .select({
      meterAssignmentId: meterReadings.meterAssignmentId,
      currentReading: meterReadings.currentReading,
      readingAt: meterReadings.readingAt,
    })
    .from(meterReadings)
    .innerJoin(
      meterAssignments,
      eq(meterReadings.meterAssignmentId, meterAssignments.id),
    )
    .where(isNull(meterAssignments.removedAt))
    .orderBy(desc(meterReadings.readingAt), desc(meterReadings.createdAt));

  const latestByAssignment = new Map<
    string,
    { currentReading: string; readingAt: Date }
  >();
  for (const row of latestReadings) {
    if (!latestByAssignment.has(row.meterAssignmentId)) {
      latestByAssignment.set(row.meterAssignmentId, {
        currentReading: row.currentReading,
        readingAt: row.readingAt,
      });
    }
  }

  const currentMonth = getNairobiMonthWindow(new Date());
  return activeRows.flatMap((row) => {
    const latest = latestByAssignment.get(row.assignmentId);
    if (latest && isWithinNairobiMonth(latest.readingAt, currentMonth)) {
      return [];
    }
    return [{
      assignmentId: row.assignmentId,
      meterId: row.meterId,
      meterSerialNumber: row.meterSerialNumber,
      accountId: row.accountId,
      accountNumber: row.accountNumber,
      customerId: row.customerId,
      customerName: row.customerName,
      serviceVariantName: row.serviceVariantName,
      locationDescription: row.locationDescription,
      baselineReading: latest?.currentReading ?? row.initialReading,
      latestReadingAt: latest ? latest.readingAt.toISOString() : null,
      assignedAt: row.assignedAt.toISOString(),
    }];
  });
}
