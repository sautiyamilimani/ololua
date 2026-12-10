import { sql } from "drizzle-orm";
import { signedMoneyToCents } from "./state";

type DatabaseTransaction = Parameters<Parameters<typeof import("@/lib/db").db.transaction>[0]>[0];

export async function getCustomerAccountBalanceCents(
  transaction: DatabaseTransaction,
  accountId: string,
): Promise<bigint> {
  const result = await transaction.execute<{ balance: string }>(sql`
    SELECT ROUND((
      COALESCE((
        SELECT SUM(b.total_amount)
        FROM customer_meter_billings b
        WHERE b.customer_meter_account_id = ${accountId}
          AND b.status <> 'CANCELLED'
      ), 0)
      - COALESCE((
        SELECT SUM(a.allocated_amount)
        FROM customer_meter_payment_allocations a
        INNER JOIN customer_meter_billings b ON b.id = a.billing_id
        WHERE a.customer_meter_account_id = ${accountId}
          AND b.status <> 'CANCELLED'
      ), 0)
      + COALESCE((
        SELECT SUM(r.reversed_amount)
        FROM payment_allocation_reversals r
        INNER JOIN customer_meter_billings b ON b.id = r.billing_id
        WHERE r.customer_meter_account_id = ${accountId}
          AND b.status <> 'CANCELLED'
      ), 0)
      - COALESCE((
        SELECT SUM(c.amount)
        FROM customer_account_credit_entries c
        WHERE c.customer_meter_account_id = ${accountId}
          AND c.entry_type <> 'ALLOCATION'
          AND (
            c.entry_type <> 'METER_READING_ADJUSTMENT'
            OR EXISTS (
              SELECT 1
              FROM customer_meter_billings adjusted_b
              WHERE adjusted_b.id = c.billing_id
                AND adjusted_b.status <> 'CANCELLED'
            )
          )
      ), 0)
    ), 2)::text AS balance
  `);
  const balance = signedMoneyToCents(result.rows[0]?.balance ?? "0.00");
  if (balance === null) {
    throw new Error("Customer account balance returned an invalid amount.");
  }
  return balance;
}
