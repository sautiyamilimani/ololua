import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerAccountCreditEntries,
  customerMeterAccounts,
  customerMeterBillings,
  customerMeterPayments,
  customerMeterPaymentStatusChecks,
  customerMeterPaymentAllocations,
  customers,
  meterAssignments,
  meterReadings,
  meters,
  paymentAllocationReversals,
} from "@/lib/db/schema";
import {
  signedCentsToMoney,
  signedMoneyToCents,
} from "@/lib/payments/state";
import {
  calculateInvoiceRegisterAmounts,
  filterInvoiceRegisterByStatus,
  getNairobiCalendarDate,
  sortInvoiceRegister,
  type InvoiceDisplayStatus,
  type InvoiceRegisterSortDirection,
  type InvoiceRegisterSortKey,
  type InvoiceRegisterSummary,
  summarizeInvoiceRegisterAmounts,
} from "./state";

const MAX_SEARCH_LENGTH = 100;
const MAX_RESULTS = 100;

export type InvoiceRegisterItem = {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string | null;
  stkPaymentId?: string | null;
  stkPaymentStatus?: string | null;
  stkPaymentCanBeQueried?: boolean;
  stkPaymentFailureMessage?: string | null;
  customerNumber: string;
  accountNumber: string;
  meterSerialNumber: string;
  meterLocation: string | null;
  billingPeriodStart: string;
  billingPeriodEnd: string;
  previousReading: string;
  currentReading: string;
  consumption: string;
  issuedAt: string;
  dueDate: string;
  originalAmount: string;
  adjustedAmount: string;
  correctionAdjustment: string;
  allocatedAmount: string;
  outstandingAmount: string;
  status: InvoiceDisplayStatus;
};

type InvoiceFinancialRow = {
  totalAmount: string;
  storedStatus: string;
  dueDate: string;
  adjustmentLedgerAmount: string;
  allocatedAmount: string;
  reversedAmount: string;
};

export type ListInvoiceRegisterOptions = {
  search?: string;
  status?: InvoiceDisplayStatus;
  sort?: InvoiceRegisterSortKey;
  direction?: InvoiceRegisterSortDirection;
  limit?: number;
  includeCustomerPhone?: boolean;
  includeStkPaymentStatus?: boolean;
};

function getLatestStkPaymentSelect() {
  const latestPayment = sql`
    SELECT ${customerMeterPayments.id}
    FROM ${customerMeterPayments}
    WHERE ${customerMeterPayments.requestedBillingId} = ${customerMeterBillings.id}
      AND ${customerMeterPayments.paymentMethod} = 'mpesa'
    ORDER BY ${customerMeterPayments.createdAt} DESC, ${customerMeterPayments.id} DESC
    LIMIT 1
  `;

  return {
    stkPaymentId: sql<string | null>`(${latestPayment})`,
    stkPaymentStatus: sql<string | null>`(
      SELECT ${customerMeterPayments.status}
      FROM ${customerMeterPayments}
      WHERE ${customerMeterPayments.id} = (${latestPayment})
    )`,
    stkPaymentCanBeQueried: sql<boolean>`COALESCE((
      SELECT ${customerMeterPayments.checkoutRequestId} IS NOT NULL
        AND ${customerMeterPayments.merchantRequestId} IS NOT NULL
      FROM ${customerMeterPayments}
      WHERE ${customerMeterPayments.id} = (${latestPayment})
    ), false)`,
    stkPaymentFailureMessage: sql<string | null>`(
      SELECT ${customerMeterPaymentStatusChecks.resultDescription}
      FROM ${customerMeterPaymentStatusChecks}
      WHERE ${customerMeterPaymentStatusChecks.paymentId} = (${latestPayment})
        AND ${customerMeterPaymentStatusChecks.checkType} = 'STK_QUERY'
        AND ${customerMeterPaymentStatusChecks.status} = 'FAILED'
        AND ${customerMeterPaymentStatusChecks.resultDescription} IS NOT NULL
      ORDER BY ${customerMeterPaymentStatusChecks.createdAt} DESC,
        ${customerMeterPaymentStatusChecks.id} DESC
      LIMIT 1
    )`,
  };
}

function getInvoiceFinancialSelect() {
  return {
    totalAmount: customerMeterBillings.totalAmount,
    storedStatus: customerMeterBillings.status,
    dueDate: customerMeterBillings.dueDate,
    adjustmentLedgerAmount: sql<string>`
      ROUND(COALESCE((
        SELECT SUM(${customerAccountCreditEntries.amount})
        FROM ${customerAccountCreditEntries}
        WHERE ${customerAccountCreditEntries.billingId} = ${customerMeterBillings.id}
          AND ${customerAccountCreditEntries.entryType} = 'METER_READING_ADJUSTMENT'
      ), 0), 2)::text
    `,
    allocatedAmount: sql<string>`
      ROUND(
        COALESCE((
          SELECT SUM(${customerMeterPaymentAllocations.allocatedAmount})
          FROM ${customerMeterPaymentAllocations}
          WHERE ${customerMeterPaymentAllocations.billingId} = ${customerMeterBillings.id}
        ), 0)
        -
        COALESCE((
          SELECT SUM(${customerAccountCreditEntries.amount})
          FROM ${customerAccountCreditEntries}
          WHERE ${customerAccountCreditEntries.billingId} = ${customerMeterBillings.id}
            AND ${customerAccountCreditEntries.entryType} = 'ALLOCATION'
        ), 0),
        2
      )::text
    `,
    reversedAmount: sql<string>`
      ROUND(COALESCE((
        SELECT SUM(${paymentAllocationReversals.reversedAmount})
        FROM ${paymentAllocationReversals}
        WHERE ${paymentAllocationReversals.billingId} = ${customerMeterBillings.id}
      ), 0), 2)::text
    `,
  };
}

function calculateInvoiceAmounts(
  row: InvoiceFinancialRow,
  todayInNairobi: string,
) {
  const adjustmentLedgerCents = signedMoneyToCents(row.adjustmentLedgerAmount);
  if (adjustmentLedgerCents === null) {
    throw new Error("An invoice correction adjustment has an invalid amount.");
  }

  return calculateInvoiceRegisterAmounts({
    storedStatus: row.storedStatus,
    dueDate: row.dueDate,
    todayInNairobi,
    totalAmount: row.totalAmount,
    correctionAdjustment: signedCentsToMoney(-adjustmentLedgerCents),
    allocatedAmount: row.allocatedAmount,
    reversedAmount: row.reversedAmount,
  });
}

export async function listInvoiceRegister(
  options: ListInvoiceRegisterOptions = {},
): Promise<InvoiceRegisterItem[]> {
  const searchTerm = options.search?.trim().slice(0, MAX_SEARCH_LENGTH) ?? "";
  const escapedSearch = searchTerm.replace(/[\\%_]/gu, "\\$&");
  const limit = Math.min(Math.max(options.limit ?? MAX_RESULTS, 1), MAX_RESULTS);
  const conditions: SQL[] = [];

  if (escapedSearch) {
    const searchCondition = or(
      ilike(customerMeterBillings.invoiceNumber, `%${escapedSearch}%`),
      ilike(customers.fullName, `%${escapedSearch}%`),
      ilike(customers.customerNumber, `%${escapedSearch}%`),
      ilike(customerMeterAccounts.accountNumber, `%${escapedSearch}%`),
      ilike(meters.serialNumber, `%${escapedSearch}%`),
    );
    if (searchCondition) conditions.push(searchCondition);
  }

  const rows = await db
    .select({
      id: customerMeterBillings.id,
      invoiceNumber: customerMeterBillings.invoiceNumber,
      customerName: customers.fullName,
      ...(options.includeCustomerPhone
        ? { customerPhone: customers.phone }
        : {}),
      ...(options.includeStkPaymentStatus
        ? getLatestStkPaymentSelect()
        : {}),
      customerNumber: customers.customerNumber,
      accountNumber: customerMeterAccounts.accountNumber,
      meterSerialNumber: meters.serialNumber,
      meterLocation: meterAssignments.locationDescription,
      billingPeriodStart: customerMeterBillings.billingPeriodStart,
      billingPeriodEnd: customerMeterBillings.billingPeriodEnd,
      previousReading: customerMeterBillings.previousReading,
      currentReading: customerMeterBillings.currentReading,
      consumption: customerMeterBillings.consumption,
      issuedAt: customerMeterBillings.issuedAt,
      ...getInvoiceFinancialSelect(),
    })
    .from(customerMeterBillings)
    .innerJoin(
      customerMeterAccounts,
      eq(customerMeterBillings.customerMeterAccountId, customerMeterAccounts.id),
    )
    .innerJoin(
      customers,
      eq(customerMeterAccounts.customerId, customers.id),
    )
    .innerJoin(
      meterReadings,
      eq(customerMeterBillings.meterReadingId, meterReadings.id),
    )
    .innerJoin(
      meterAssignments,
      eq(meterReadings.meterAssignmentId, meterAssignments.id),
    )
    .innerJoin(
      meters,
      eq(meterAssignments.meterId, meters.id),
    )
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(customerMeterBillings.issuedAt), desc(customerMeterBillings.id))
    .limit(limit);

  const todayInNairobi = getNairobiCalendarDate(new Date());
  const invoices = rows.map((row) => {
    const amounts = calculateInvoiceAmounts(row, todayInNairobi);

    return {
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      customerName: row.customerName,
      ...("customerPhone" in row
        ? { customerPhone: row.customerPhone ?? null }
        : {}),
      ...("stkPaymentId" in row
        ? {
            stkPaymentId: row.stkPaymentId ?? null,
            stkPaymentStatus: row.stkPaymentStatus ?? null,
            stkPaymentCanBeQueried: row.stkPaymentCanBeQueried ?? false,
            stkPaymentFailureMessage: row.stkPaymentFailureMessage ?? null,
          }
        : {}),
      customerNumber: row.customerNumber,
      accountNumber: row.accountNumber,
      meterSerialNumber: row.meterSerialNumber,
      meterLocation: row.meterLocation,
      billingPeriodStart: row.billingPeriodStart,
      billingPeriodEnd: row.billingPeriodEnd,
      previousReading: row.previousReading,
      currentReading: row.currentReading,
      consumption: row.consumption,
      issuedAt: row.issuedAt.toISOString(),
      dueDate: row.dueDate,
      originalAmount: row.totalAmount,
      adjustedAmount: amounts.adjustedAmount,
      correctionAdjustment: amounts.correctionAdjustment,
      allocatedAmount: amounts.allocatedAmount,
      outstandingAmount: amounts.outstandingAmount,
      status: amounts.status,
    };
  });

  const filteredInvoices = options.status
    ? filterInvoiceRegisterByStatus(invoices, options.status)
    : invoices;
  return options.sort
    ? sortInvoiceRegister(
        filteredInvoices,
        options.sort,
        options.direction ?? "asc",
      )
    : filteredInvoices;
}

export async function getInvoiceRegisterSummary(): Promise<InvoiceRegisterSummary> {
  const rows = await db
    .select(getInvoiceFinancialSelect())
    .from(customerMeterBillings);
  const todayInNairobi = getNairobiCalendarDate(new Date());
  return summarizeInvoiceRegisterAmounts(
    rows.map((row) => calculateInvoiceAmounts(row, todayInNairobi)),
  );
}
