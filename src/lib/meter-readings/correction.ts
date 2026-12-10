import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerAccountCreditEntries,
  customerMeterAccounts,
  customerMeterBillings,
  customerNotifications,
  customerUserAccess,
  customers,
  emailOutbox,
  meterAssignments,
  meterReadings,
  meters,
} from "@/lib/db/schema";
import type { CorrectMeterReadingInput } from "./input";
import { authorizeReadingSubmitter } from "./management";
import { getReadingConsumption } from "./state";
import { calculateBillingAmount } from "../meter-billings/state";
import {
  getCustomerAccountBalanceCents,
} from "../payments/account-balance";
import {
  centsToMoney,
  signedCentsToMoney,
  signedMoneyToCents,
} from "../payments/state";
import { READINGS_CORRECT_PERMISSION } from "@/lib/auth/permissions";
import type { SessionPolicy } from "@/lib/auth/policy";

export type CorrectMeterReadingResult =
  | {
      kind: "success";
      readingId: string;
      previousReading: string;
      currentReading: string;
      consumption: string;
      balanceAdjustment: string;
      accountBalance: string;
      emailQueued: boolean;
      sessionPolicy: SessionPolicy;
    }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "reading-not-found" }
  | { kind: "invalid-reading-sequence"; previousReading: string; nextReading: string | null }
  | { kind: "duplicate-correction" };

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type AffectedInvoice = {
  billingId: string;
  invoiceNumber: string;
  meterReadingId: string;
  status: string;
  tariffRate: string;
  totalAmount: string;
};

async function getEffectiveInvoiceCents(
  transaction: DatabaseTransaction,
  invoice: AffectedInvoice,
): Promise<bigint> {
  const result = await transaction.execute<{ adjustment: string }>(sql`
    SELECT ROUND(COALESCE(SUM(amount), 0), 2)::text AS adjustment
    FROM customer_account_credit_entries
    WHERE billing_id = ${invoice.billingId}
      AND entry_type = 'METER_READING_ADJUSTMENT'
  `);
  const original = signedMoneyToCents(invoice.totalAmount);
  const creditEntries = signedMoneyToCents(result.rows[0]?.adjustment ?? "0.00");
  if (original === null || creditEntries === null) {
    throw new Error("A stored invoice adjustment has an invalid amount.");
  }
  return original - creditEntries;
}

function getLocalMonthLabel(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  }).format(value);
}

export async function correctMeterReading(
  sessionToken: string,
  readingId: string,
  input: CorrectMeterReadingInput,
): Promise<CorrectMeterReadingResult> {
  const now = new Date();
  const requestId = randomUUID();

  return db.transaction(async (transaction) => {
    const authorization = await authorizeReadingSubmitter(
      transaction,
      sessionToken,
      now,
      READINGS_CORRECT_PERMISSION,
    );
    if (authorization.kind !== "authorized") return authorization;

    const [existingCorrection] = await transaction
      .select({ id: customerNotifications.id })
      .from(customerNotifications)
      .where(eq(
        customerNotifications.idempotencyKey,
        `reading-correction:${input.idempotencyKey}`,
      ))
      .limit(1);
    if (existingCorrection) return { kind: "duplicate-correction" as const };

    const [readingReference] = await transaction
      .select({ assignmentId: meterReadings.meterAssignmentId })
      .from(meterReadings)
      .where(eq(meterReadings.id, readingId))
      .limit(1);
    if (!readingReference) return { kind: "reading-not-found" as const };

    const [assignment] = await transaction
      .select({
        id: meterAssignments.id,
        accountId: meterAssignments.customerMeterAccountId,
        meterId: meterAssignments.meterId,
        initialReading: meterAssignments.initialReading,
      })
      .from(meterAssignments)
      .where(eq(meterAssignments.id, readingReference.assignmentId))
      .limit(1)
      .for("update");
    if (!assignment) return { kind: "reading-not-found" as const };

    const [account] = await transaction
      .select({
        customerId: customerMeterAccounts.customerId,
        accountNumber: customerMeterAccounts.accountNumber,
      })
      .from(customerMeterAccounts)
      .where(eq(customerMeterAccounts.id, assignment.accountId))
      .limit(1)
      .for("update");
    if (!account) return { kind: "reading-not-found" as const };

    const [reading] = await transaction
      .select({
        id: meterReadings.id,
        readingAt: meterReadings.readingAt,
        previousReading: meterReadings.previousReading,
        currentReading: meterReadings.currentReading,
        consumption: meterReadings.consumption,
        unusualConsumptionFlag: meterReadings.unusualConsumptionFlag,
      })
      .from(meterReadings)
      .where(
        and(
          eq(meterReadings.id, readingId),
          eq(meterReadings.meterAssignmentId, assignment.id),
        ),
      )
      .limit(1)
      .for("update");
    if (!reading) return { kind: "reading-not-found" as const };

    const [previous] = await transaction
      .select({ currentReading: meterReadings.currentReading })
      .from(meterReadings)
      .where(
        and(
          eq(meterReadings.meterAssignmentId, assignment.id),
          lt(meterReadings.readingAt, reading.readingAt),
        ),
      )
      .orderBy(desc(meterReadings.readingAt))
      .limit(1)
      .for("update");
    const previousReading = previous?.currentReading ?? assignment.initialReading;

    const [next] = await transaction
      .select({
        id: meterReadings.id,
        currentReading: meterReadings.currentReading,
      })
      .from(meterReadings)
      .where(
        and(
          eq(meterReadings.meterAssignmentId, assignment.id),
          gt(meterReadings.readingAt, reading.readingAt),
        ),
      )
      .orderBy(asc(meterReadings.readingAt))
      .limit(1)
      .for("update");

    const consumption = getReadingConsumption(
      previousReading,
      input.currentReading,
    );
    const nextConsumption = next
      ? getReadingConsumption(input.currentReading, next.currentReading)
      : "0.000";
    if (consumption === null || nextConsumption === null) {
      return {
        kind: "invalid-reading-sequence" as const,
        previousReading,
        nextReading: next?.currentReading ?? null,
      };
    }
    if (input.currentReading === reading.currentReading) {
      return {
        kind: "success",
        readingId: reading.id,
        previousReading,
        currentReading: reading.currentReading,
        consumption: reading.consumption,
        balanceAdjustment: "0.00",
        accountBalance: signedCentsToMoney(
          await getCustomerAccountBalanceCents(transaction, assignment.accountId),
        ),
        emailQueued: false,
        sessionPolicy: authorization.policy,
      };
    }

    const affectedReadingIds = [reading.id, ...(next ? [next.id] : [])];
    const billRows = await transaction
      .select({
        billingId: customerMeterBillings.id,
        invoiceNumber: customerMeterBillings.invoiceNumber,
        meterReadingId: customerMeterBillings.meterReadingId,
        status: customerMeterBillings.status,
        tariffRate: customerMeterBillings.tariffRate,
        totalAmount: customerMeterBillings.totalAmount,
      })
      .from(customerMeterBillings)
      .where(inArray(customerMeterBillings.meterReadingId, affectedReadingIds))
      .orderBy(asc(customerMeterBillings.meterReadingId))
      .for("update");
    const billByReadingId = new Map(
      billRows.map((bill) => [bill.meterReadingId, bill satisfies AffectedInvoice]),
    );
    const readingBill = billByReadingId.get(reading.id);
    const nextBill = next ? billByReadingId.get(next.id) : undefined;
    if (!readingBill || (next && !nextBill)) {
      throw new Error("An accepted meter reading is missing its invoice.");
    }

    const invoiceChanges: Array<{
      invoice: AffectedInvoice;
      newTotalCents: bigint;
      deltaCents: bigint;
    }> = [];
    const readingsToReprice = [
      {
        invoice: readingBill,
        readingConsumption: consumption,
      },
      ...(next && nextBill
        ? [{ invoice: nextBill, readingConsumption: nextConsumption }]
        : []),
    ];
    for (const affected of readingsToReprice) {
      if (affected.invoice.status === "CANCELLED") continue;
      const newTotal = calculateBillingAmount(
        affected.readingConsumption,
        affected.invoice.tariffRate,
      );
      if (newTotal === null) {
        throw new Error("A stored invoice tariff rate is invalid.");
      }
      const newTotalCents = signedMoneyToCents(newTotal);
      if (newTotalCents === null) {
        throw new Error("A recalculated invoice amount is invalid.");
      }
      const currentEffectiveCents = await getEffectiveInvoiceCents(
        transaction,
        affected.invoice,
      );
      invoiceChanges.push({
        invoice: affected.invoice,
        newTotalCents,
        deltaCents: newTotalCents - currentEffectiveCents,
      });
    }

    for (const change of invoiceChanges) {
      if (change.deltaCents === BigInt(0)) continue;
      const ledgerAmount = signedCentsToMoney(-change.deltaCents);
      await transaction.insert(customerAccountCreditEntries).values({
        customerMeterAccountId: assignment.accountId,
        creditScope: "METER_ASSIGNMENT",
        entryType: "METER_READING_ADJUSTMENT",
        amount: ledgerAmount,
        meterAssignmentId: assignment.id,
        meterReadingId: reading.id,
        billingId: change.invoice.billingId,
        idempotencyKey: `${input.idempotencyKey}:${change.invoice.billingId}`,
        createdBy: authorization.actorId,
        createdAt: now,
      });
    }

    await transaction
      .update(meterReadings)
      .set({
        previousReading,
        currentReading: input.currentReading,
        consumption,
        unusualConsumptionFlag: consumption === "0.000",
      })
      .where(eq(meterReadings.id, reading.id));
    if (next) {
      await transaction
        .update(meterReadings)
        .set({
          previousReading: input.currentReading,
          consumption: nextConsumption,
          unusualConsumptionFlag: nextConsumption === "0.000",
        })
        .where(eq(meterReadings.id, next.id));
    }

    const balanceDelta = invoiceChanges.reduce(
      (total, change) => total + change.deltaCents,
      BigInt(0),
    );
    const accountBalance = await getCustomerAccountBalanceCents(
      transaction,
      assignment.accountId,
    );
    const [customer] = await transaction
      .select({
        fullName: customers.fullName,
        email: customers.email,
        emailVerifiedAt: customers.emailVerifiedAt,
        customerNumber: customers.customerNumber,
      })
      .from(customers)
      .where(eq(customers.id, account.customerId))
      .limit(1);
    if (!customer) throw new Error("The customer for a meter account was not found.");
    const [meter] = await transaction
      .select({ serialNumber: meters.serialNumber })
      .from(meters)
      .where(eq(meters.id, assignment.meterId))
      .limit(1);
    if (!meter) throw new Error("The meter for a meter assignment was not found.");

    const monthLabel = getLocalMonthLabel(reading.readingAt);
    const balanceText =
      balanceDelta > BigInt(0)
        ? `an increase of KES ${signedCentsToMoney(balanceDelta)} in the amount owed`
        : balanceDelta < BigInt(0)
          ? `a credit of KES ${signedCentsToMoney(-balanceDelta)}`
          : "no change to the account balance";
    const currentBalanceText =
      accountBalance > BigInt(0)
        ? `KES ${signedCentsToMoney(accountBalance)} is owed`
        : accountBalance < BigInt(0)
          ? `KES ${signedCentsToMoney(-accountBalance)} is available as credit`
          : "the account balance is settled";
    const message =
      `The ${monthLabel} meter reading for ${meter.serialNumber} on account ${account.accountNumber} was corrected from ${reading.currentReading} m³ to ${input.currentReading} m³. ` +
      `The net adjustment across the corrected and following invoices is ${balanceText}. ` +
      `After the adjustment, ${currentBalanceText}.`;
    const notificationKey = `reading-correction:${input.idempotencyKey}`;

    await transaction.insert(customerNotifications).values({
      customerId: account.customerId,
      notificationType: "METER_READING_CORRECTION",
      title: "Meter reading corrected",
      message,
      meterReadingId: reading.id,
      data: {
        accountNumber: account.accountNumber,
        meterSerialNumber: meter.serialNumber,
        readingMonth: monthLabel,
        previousReading: reading.currentReading,
        correctedReading: input.currentReading,
        balanceAdjustment: signedCentsToMoney(balanceDelta),
        accountBalance: signedCentsToMoney(accountBalance),
      },
      idempotencyKey: notificationKey,
      createdAt: now,
    });

    let emailQueued = false;
    if (customer.email !== null && customer.emailVerifiedAt !== null) {
      const [portalUser] = await transaction
        .select({ userId: customerUserAccess.userId })
        .from(customerUserAccess)
        .where(
          and(
            eq(customerUserAccess.customerId, account.customerId),
            isNull(customerUserAccess.revokedAt),
          ),
        )
        .limit(1);
      await transaction.insert(emailOutbox).values({
        recipientUserId: portalUser?.userId ?? null,
        recipientEmail: customer.email,
        templateKey: "meter_reading_adjustment",
        templateData: {
          fullName: customer.fullName,
          customerNumber: customer.customerNumber,
          accountNumber: account.accountNumber,
          meterSerialNumber: meter.serialNumber,
          readingMonth: monthLabel,
          previousReading: reading.currentReading,
          correctedReading: input.currentReading,
          balanceAdjustment: signedCentsToMoney(balanceDelta),
          accountBalance: signedCentsToMoney(accountBalance),
        },
        secretPayloadEncrypted: null,
        status: "queued",
        attempts: 0,
        maxAttempts: 5,
        nextAttemptAt: now,
        idempotencyKey: `meter-reading-correction:${input.idempotencyKey}`,
        createdAt: now,
        updatedAt: now,
      });
      emailQueued = true;
    }

    await transaction.insert(auditLogs).values({
      actorUserId: authorization.actorId,
      action: "meter_reading.correct",
      entityType: "meter_reading",
      entityId: reading.id,
      oldValues: {
        previousReading: reading.previousReading,
        currentReading: reading.currentReading,
        consumption: reading.consumption,
        unusualConsumptionFlag: reading.unusualConsumptionFlag,
      },
      newValues: {
        previousReading,
        currentReading: input.currentReading,
        consumption,
        unusualConsumptionFlag: consumption === "0.000",
        balanceAdjustment: signedCentsToMoney(balanceDelta),
        accountBalance: signedCentsToMoney(accountBalance),
        affectedInvoices: invoiceChanges.map((change) => ({
          invoiceNumber: change.invoice.invoiceNumber,
          oldEffectiveAmount: signedCentsToMoney(
            change.newTotalCents - change.deltaCents,
          ),
          correctedAmount: centsToMoney(change.newTotalCents),
          amountDelta: signedCentsToMoney(change.deltaCents),
        })),
        customerNotificationId: notificationKey,
        emailQueued,
      },
      metadata: {
        reason: input.reason,
        requestId,
        idempotencyKey: input.idempotencyKey,
      },
      createdAt: now,
    });

    return {
      kind: "success",
      readingId: reading.id,
      previousReading,
      currentReading: input.currentReading,
      consumption,
      balanceAdjustment: signedCentsToMoney(balanceDelta),
      accountBalance: signedCentsToMoney(accountBalance),
      emailQueued,
      sessionPolicy: authorization.policy,
    };
  });
}
