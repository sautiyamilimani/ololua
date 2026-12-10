import { sql } from "drizzle-orm";
import type { db } from "@/lib/db";
import { moneyToCents, signedMoneyToCents } from "./state";

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type InvoiceSettlement = {
  paymentAllocatedCents: bigint;
  paymentReversedCents: bigint;
  creditAllocationLedgerCents: bigint;
  correctionAdjustmentCents: bigint;
};

export async function getInvoiceSettlement(
  transaction: DatabaseTransaction,
  billingId: string,
): Promise<InvoiceSettlement> {
  const result = await transaction.execute<{
    allocated: string;
    reversed: string;
    credit_allocations: string;
    correction_adjustments: string;
  }>(sql`
    SELECT
      ROUND(COALESCE((
        SELECT SUM("allocated_amount")
        FROM "customer_meter_payment_allocations"
        WHERE "billing_id" = ${billingId}
      ), 0), 2)::text AS allocated,
      ROUND(COALESCE((
        SELECT SUM("reversed_amount")
        FROM "payment_allocation_reversals"
        WHERE "billing_id" = ${billingId}
      ), 0), 2)::text AS reversed,
      ROUND(COALESCE((
        SELECT SUM("amount")
        FROM "customer_account_credit_entries"
        WHERE "billing_id" = ${billingId}
          AND "entry_type" = 'ALLOCATION'
      ), 0), 2)::text AS credit_allocations,
      ROUND(COALESCE((
        SELECT SUM("amount")
        FROM "customer_account_credit_entries"
        WHERE "billing_id" = ${billingId}
          AND "entry_type" = 'METER_READING_ADJUSTMENT'
      ), 0), 2)::text AS correction_adjustments
  `);
  const row = result.rows[0];
  if (!row) {
    throw new Error("Invoice settlement query returned no result.");
  }

  const paymentAllocatedCents = moneyToCents(row.allocated);
  const paymentReversedCents = moneyToCents(row.reversed);
  const creditAllocationLedgerCents = signedMoneyToCents(row.credit_allocations);
  const correctionAdjustmentCents = signedMoneyToCents(row.correction_adjustments);
  if (
    paymentAllocatedCents === null ||
    paymentReversedCents === null ||
    creditAllocationLedgerCents === null ||
    correctionAdjustmentCents === null
  ) {
    throw new Error("Invoice settlement query returned an invalid amount.");
  }
  if (
    paymentReversedCents > paymentAllocatedCents ||
    creditAllocationLedgerCents > BigInt(0)
  ) {
    throw new Error("Invoice settlement entries violate their amount limits.");
  }

  return {
    paymentAllocatedCents,
    paymentReversedCents,
    creditAllocationLedgerCents,
    correctionAdjustmentCents,
  };
}

export function calculateInvoiceBalance(
  totalAmount: string,
  settlement: InvoiceSettlement,
): {
  effectiveTotalCents: bigint;
  settledCents: bigint;
  outstandingCents: bigint;
} {
  const totalCents = moneyToCents(totalAmount);
  if (totalCents === null) {
    throw new Error("Invoice total amount is invalid.");
  }
  const effectiveTotalCents =
    totalCents - settlement.correctionAdjustmentCents;
  const settledCents =
    settlement.paymentAllocatedCents -
    settlement.paymentReversedCents -
    settlement.creditAllocationLedgerCents;

  return {
    effectiveTotalCents,
    settledCents,
    outstandingCents: effectiveTotalCents - settledCents,
  };
}

export function getStoredInvoiceStatus(
  outstandingCents: bigint,
  settledCents: bigint,
): "PAID" | "PARTIALLY_PAID" | "UNPAID" {
  if (outstandingCents <= BigInt(0)) return "PAID";
  if (settledCents > BigInt(0)) return "PARTIALLY_PAID";
  return "UNPAID";
}
