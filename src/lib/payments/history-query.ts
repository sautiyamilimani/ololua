import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerMeterAccounts,
  customerMeterPayments,
  customers,
} from "@/lib/db/schema";

export const PAYMENT_HISTORY_PAGE_SIZE = 25;

export type PaymentHistoryStatus =
  | "PENDING"
  | "COMPLETED"
  | "FAILED"
  | "REVERSED";

export type PaymentHistoryItem = {
  id: string;
  receiptNumber: string;
  customerName: string;
  customerNumber: string;
  accountNumber: string;
  amount: string;
  paymentMethod: string;
  status: string;
  paidAt: Date | null;
  externalReference: string | null;
  requestedBillingId: string | null;
  canQueryStkStatus: boolean;
};

type PaymentHistoryScope = {
  customerIds?: readonly string[];
  status?: PaymentHistoryStatus;
  search?: string;
};

function getScopeCondition(
  scope: PaymentHistoryScope,
): SQL | undefined {
  const conditions: SQL[] = [];
  if (scope.customerIds) {
    conditions.push(
      inArray(customers.id, [...scope.customerIds]),
    );
  }
  if (scope.status) {
    conditions.push(eq(customerMeterPayments.status, scope.status));
  }
  const searchTerm = scope.search?.trim().slice(0, 100) ?? "";
  if (searchTerm) {
    const escapedSearch = searchTerm.replace(/[\\%_]/gu, "\\$&");
    const searchCondition = or(
      ilike(customerMeterPayments.receiptNumber, `%${escapedSearch}%`),
      ilike(customers.fullName, `%${escapedSearch}%`),
      ilike(customers.customerNumber, `%${escapedSearch}%`),
      ilike(customerMeterAccounts.accountNumber, `%${escapedSearch}%`),
      ilike(customerMeterPayments.externalReference, `%${escapedSearch}%`),
    );
    if (searchCondition) conditions.push(searchCondition);
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

export async function countPaymentHistory(
  scope: PaymentHistoryScope = {},
): Promise<number> {
  if (scope.customerIds?.length === 0) return 0;

  const condition = getScopeCondition(scope);
  const query = db
    .select({ total: count() })
    .from(customerMeterPayments)
    .innerJoin(
      customerMeterAccounts,
      eq(
        customerMeterPayments.customerMeterAccountId,
        customerMeterAccounts.id,
      ),
    )
    .innerJoin(
      customers,
      eq(customerMeterAccounts.customerId, customers.id),
    );

  const rows = condition ? await query.where(condition) : await query;
  const result = rows[0];
  if (!result) {
    throw new Error("Payment history count query returned no result.");
  }
  return result.total;
}

export async function listPaymentHistory({
  customerIds,
  status,
  search,
  page,
}: PaymentHistoryScope & {
  page: number;
}): Promise<PaymentHistoryItem[]> {
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new Error("Payment history page must be a positive safe integer.");
  }
  if (customerIds?.length === 0) return [];

  const offset = (page - 1) * PAYMENT_HISTORY_PAGE_SIZE;
  if (!Number.isSafeInteger(offset)) {
    throw new Error("Payment history page offset is outside the safe range.");
  }

  const scope = { customerIds, status, search };
  const condition = getScopeCondition(scope);
  const query = db
    .select({
      id: customerMeterPayments.id,
      receiptNumber: customerMeterPayments.receiptNumber,
      customerName: customers.fullName,
      customerNumber: customers.customerNumber,
      accountNumber: customerMeterAccounts.accountNumber,
      amount: customerMeterPayments.amount,
      paymentMethod: customerMeterPayments.paymentMethod,
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
      externalReference: customerMeterPayments.externalReference,
      requestedBillingId: customerMeterPayments.requestedBillingId,
      canQueryStkStatus: sql<boolean>`(
        ${customerMeterPayments.checkoutRequestId} IS NOT NULL
        AND ${customerMeterPayments.merchantRequestId} IS NOT NULL
      )`,
    })
    .from(customerMeterPayments)
    .innerJoin(
      customerMeterAccounts,
      eq(
        customerMeterPayments.customerMeterAccountId,
        customerMeterAccounts.id,
      ),
    )
    .innerJoin(
      customers,
      eq(customerMeterAccounts.customerId, customers.id),
    );

  const baseQuery = condition ? query.where(condition) : query;

  return baseQuery
    .orderBy(
      desc(sql`coalesce(${customerMeterPayments.paidAt}, ${customerMeterPayments.createdAt})`),
      desc(customerMeterPayments.id),
    )
    .limit(PAYMENT_HISTORY_PAGE_SIZE)
    .offset(offset);
}

