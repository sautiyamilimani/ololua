import { sql } from "drizzle-orm";
import type { db } from "@/lib/db";
import { signedMoneyToCents } from "./state";

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function getCreditBalanceCents(
  transaction: DatabaseTransaction,
  query: ReturnType<typeof sql>,
): Promise<bigint> {
  const result = await transaction.execute<{ balance: string }>(query);
  const balance = signedMoneyToCents(result.rows[0]?.balance ?? "0.00");
  if (balance === null || balance < BigInt(0)) {
    throw new Error("Stored customer credit balance is invalid.");
  }
  return balance;
}

export function getMeterAssignmentCreditCents(
  transaction: DatabaseTransaction,
  accountId: string,
  meterAssignmentId: string,
): Promise<bigint> {
  return getCreditBalanceCents(
    transaction,
    sql`
      SELECT ROUND(COALESCE(SUM("amount"), 0), 2)::text AS balance
      FROM "customer_account_credit_entries"
      WHERE "customer_meter_account_id" = ${accountId}
        AND "meter_assignment_id" = ${meterAssignmentId}
        AND "credit_scope" = 'METER_ASSIGNMENT'
        AND "entry_type" IN (
          'PAYMENT_CREDIT',
          'REVERSAL',
          'TRANSFER_IN',
          'TRANSFER_OUT',
          'ALLOCATION'
        )
    `,
  );
}

export function getLegacyAccountCreditCents(
  transaction: DatabaseTransaction,
  accountId: string,
): Promise<bigint> {
  return getCreditBalanceCents(
    transaction,
    sql`
      SELECT ROUND(COALESCE(SUM("amount"), 0), 2)::text AS balance
      FROM "customer_account_credit_entries"
      WHERE "customer_meter_account_id" = ${accountId}
        AND "credit_scope" = 'ACCOUNT_LEGACY'
        AND "entry_type" IN (
          'PAYMENT_CREDIT',
          'REVERSAL',
          'TRANSFER_IN',
          'TRANSFER_OUT'
        )
    `,
  );
}
