import { and, desc, eq, isNotNull, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerAccountCreditEntries,
  customerMeterAccounts,
  customerMeterBillings,
  customerMeterPaymentAllocations,
  customerMeterPayments,
  customerMeterPaymentStatusChecks,
  meterAssignments,
  meterReadings,
} from "@/lib/db/schema";
import type { SessionPolicy } from "@/lib/auth/policy";
import {
  authorizePaymentRecorder,
  nextPaymentReceiptNumber,
  type PaymentDatabaseTransaction,
} from "./management";
import {
  calculateInvoiceBalance,
  getInvoiceSettlement,
  getStoredInvoiceStatus,
} from "./invoice-settlement";
import { centsToMoney, moneyToCents } from "./state";
import {
  sendDarajaStkPush,
  queryDarajaStkPush,
  type DarajaSandboxConfig,
  type DarajaStkQueryRequest,
  type DarajaStkQueryResult,
  type DarajaStkPushRequest,
  type DarajaStkPushResult,
} from "./daraja";
import type { StkPushInput } from "./stk-push-input";
import type { StkPushCallback } from "./stk-push-callback";
import {
  getStkPushFailureMessage,
  type StkPushFailureReason,
} from "./stk-push-failure";

type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";

type StkPushAttempt = {
  paymentId: string;
  status: PaymentStatus;
  amount: string;
  phoneNumber: string;
  invoiceId: string;
  outstandingAmount: string;
};

type ReservationResult =
  | {
      kind: "ready";
      attempt: StkPushAttempt;
      providerRequest: DarajaStkPushRequest;
      config: DarajaSandboxConfig;
      actorUserId: string;
      sessionPolicy: SessionPolicy;
    }
  | {
      kind: "existing";
      attempt: StkPushAttempt;
      sessionPolicy: SessionPolicy;
    }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "invoice-not-found" }
  | { kind: "invoice-not-payable" }
  | { kind: "idempotency-key-reused" }
  | { kind: "payment-request-pending" }
  | { kind: "invoice-reference-unsupported" }
  | { kind: "provider-unavailable" };

export type StkPushInitiationResult =
  | {
      kind: "success";
      attempt: StkPushAttempt;
      replayed: boolean;
      sessionPolicy: SessionPolicy;
    }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "invoice-not-found" }
  | { kind: "invoice-not-payable" }
  | { kind: "idempotency-key-reused" }
  | { kind: "payment-request-pending" }
  | { kind: "invoice-reference-unsupported" }
  | { kind: "provider-unavailable" }
  | { kind: "provider-rejected" }
  | { kind: "provider-ambiguous" };

type StkPushSender = (
  config: DarajaSandboxConfig,
  request: DarajaStkPushRequest,
) => Promise<DarajaStkPushResult>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function getAccountReference(invoiceNumber: string): string | null {
  const withoutOloluaPrefix = invoiceNumber.startsWith("OLO-")
    ? invoiceNumber.slice("OLO-".length)
    : invoiceNumber;
  const reference = withoutOloluaPrefix.replace(/-/gu, "");
  if (!/^[a-z0-9]{1,12}$/iu.test(reference)) return null;
  return reference;
}

function getStoredWholeAmount(amount: string): string | null {
  const cents = moneyToCents(amount);
  if (
    cents === null ||
    cents <= BigInt(0) ||
    cents % BigInt(100) !== BigInt(0)
  ) {
    return null;
  }
  return (cents / BigInt(100)).toString();
}

async function getOutstandingAmount(
  transaction: PaymentDatabaseTransaction,
  invoiceId: string,
  totalAmount: string,
): Promise<string> {
  const settlement = await getInvoiceSettlement(transaction, invoiceId);
  const balance = calculateInvoiceBalance(totalAmount, settlement);
  return centsToMoney(balance.outstandingCents);
}

async function reserveStkPush(
  sessionToken: string,
  invoiceId: string,
  idempotencyKey: string,
  input: StkPushInput,
  config: DarajaSandboxConfig | null,
): Promise<ReservationResult> {
  const now = new Date();

  return db.transaction(async (transaction) => {
    const authorization = await authorizePaymentRecorder(
      transaction,
      sessionToken,
      now,
    );
    if (authorization.kind !== "authorized") return authorization;

    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`,
    );

    const [existingPayment] = await transaction
      .select({
        id: customerMeterPayments.id,
        amount: customerMeterPayments.amount,
        paymentMethod: customerMeterPayments.paymentMethod,
        payerPhone: customerMeterPayments.payerPhone,
        requestedBillingId: customerMeterPayments.requestedBillingId,
        status: customerMeterPayments.status,
      })
      .from(customerMeterPayments)
      .where(eq(customerMeterPayments.idempotencyKey, idempotencyKey))
      .limit(1)
      .for("update");

    if (existingPayment) {
      const storedAmount = getStoredWholeAmount(existingPayment.amount);
      if (
        existingPayment.paymentMethod !== "mpesa" ||
        existingPayment.requestedBillingId !== invoiceId ||
        existingPayment.payerPhone !== input.phoneNumber ||
        storedAmount !== input.amount
      ) {
        return { kind: "idempotency-key-reused" };
      }

      const [invoice] = await transaction
        .select({
          id: customerMeterBillings.id,
          customerMeterAccountId: customerMeterBillings.customerMeterAccountId,
          totalAmount: customerMeterBillings.totalAmount,
        })
        .from(customerMeterBillings)
        .where(eq(customerMeterBillings.id, invoiceId))
        .limit(1)
        .for("update");
      if (!invoice) {
        throw new Error("An STK payment refers to a missing invoice.");
      }

      const outstandingAmount = await getOutstandingAmount(
        transaction,
        invoice.id,
        invoice.totalAmount,
      );
      const status = existingPayment.status;
      if (
        status !== "PENDING" &&
        status !== "COMPLETED" &&
        status !== "FAILED" &&
        status !== "REVERSED"
      ) {
        throw new Error("An STK payment has an unsupported status.");
      }

      return {
        kind: "existing",
        attempt: {
          paymentId: existingPayment.id,
          status,
          amount: input.amount,
          phoneNumber: input.phoneNumber,
          invoiceId,
          outstandingAmount,
        },
        sessionPolicy: authorization.policy,
      };
    }

    const [invoice] = await transaction
      .select({
        id: customerMeterBillings.id,
        invoiceNumber: customerMeterBillings.invoiceNumber,
        customerMeterAccountId: customerMeterBillings.customerMeterAccountId,
        totalAmount: customerMeterBillings.totalAmount,
        status: customerMeterBillings.status,
      })
      .from(customerMeterBillings)
      .where(eq(customerMeterBillings.id, invoiceId))
      .limit(1)
      .for("update");
    if (!invoice) return { kind: "invoice-not-found" };
    if (invoice.status === "CANCELLED") {
      return { kind: "invoice-not-payable" };
    }

    const [account] = await transaction
      .select({
        id: customerMeterAccounts.id,
        status: customerMeterAccounts.status,
      })
      .from(customerMeterAccounts)
      .where(eq(customerMeterAccounts.id, invoice.customerMeterAccountId))
      .limit(1)
      .for("update");
    if (!account) {
      throw new Error("An invoice refers to a missing service account.");
    }
    if (account.status !== "ACTIVE") {
      return { kind: "invoice-not-payable" };
    }

    const outstandingAmount = await getOutstandingAmount(
      transaction,
      invoice.id,
      invoice.totalAmount,
    );
    if (moneyToCents(outstandingAmount) === BigInt(0)) {
      return { kind: "invoice-not-payable" };
    }

    const [pendingPayment] = await transaction
      .select({ id: customerMeterPayments.id })
      .from(customerMeterPayments)
      .where(
        and(
          eq(customerMeterPayments.requestedBillingId, invoice.id),
          eq(customerMeterPayments.customerMeterAccountId, account.id),
          eq(customerMeterPayments.status, "PENDING"),
        ),
      )
      .limit(1)
      .for("update");
    if (pendingPayment) return { kind: "payment-request-pending" };

    const accountReference = getAccountReference(invoice.invoiceNumber);
    if (!accountReference) return { kind: "invoice-reference-unsupported" };
    if (!config) return { kind: "provider-unavailable" };

    const paymentAmount = BigInt(input.amount) * BigInt(100);
    const receiptNumber = await nextPaymentReceiptNumber(transaction);
    const [payment] = await transaction
      .insert(customerMeterPayments)
      .values({
        receiptNumber,
        idempotencyKey,
        customerMeterAccountId: account.id,
        requestedBillingId: invoice.id,
        amount: centsToMoney(paymentAmount),
        paymentMethod: "mpesa",
        status: "PENDING",
        paidAt: null,
        recordedBy: authorization.actorId,
        payerPhone: input.phoneNumber,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: customerMeterPayments.id });
    if (!payment) {
      throw new Error("The pending STK payment could not be stored.");
    }

    await transaction.insert(auditLogs).values({
      actorUserId: authorization.actorId,
      action: "customer_meter_payment.stk_push_requested",
      entityType: "customer_meter_payment",
      entityId: payment.id,
      oldValues: null,
      newValues: {
        invoiceId: invoice.id,
        amount: centsToMoney(paymentAmount),
        status: "PENDING",
      },
      createdAt: now,
    });

    const attempt: StkPushAttempt = {
      paymentId: payment.id,
      status: "PENDING",
      amount: input.amount,
      phoneNumber: input.phoneNumber,
      invoiceId: invoice.id,
      outstandingAmount,
    };

    return {
      kind: "ready",
      attempt,
      providerRequest: {
        amount: input.amount,
        phoneNumber: input.phoneNumber,
        accountReference,
      },
      config,
      actorUserId: authorization.actorId,
      sessionPolicy: authorization.policy,
    };
  });
}

async function saveProviderResult(
  paymentId: string,
  actorUserId: string,
  result: DarajaStkPushResult,
): Promise<PaymentStatus> {
  return db.transaction(async (transaction) => {
    const [payment] = await transaction
      .select({
        status: customerMeterPayments.status,
      })
      .from(customerMeterPayments)
      .where(eq(customerMeterPayments.id, paymentId))
      .limit(1)
      .for("update");
    if (!payment) {
      throw new Error("The pending STK payment could not be found.");
    }

    if (payment.status !== "PENDING") {
      if (
        payment.status === "COMPLETED" ||
        payment.status === "FAILED" ||
        payment.status === "REVERSED"
      ) {
        return payment.status;
      }
      throw new Error("The STK payment has an unsupported status.");
    }

    if (result.kind === "ambiguous") return "PENDING";

    await transaction
      .update(customerMeterPayments)
      .set(
        result.kind === "accepted"
          ? {
              checkoutRequestId: result.checkoutRequestId,
              merchantRequestId: result.merchantRequestId,
              updatedAt: new Date(),
            }
          : { status: "FAILED", updatedAt: new Date() },
      )
      .where(eq(customerMeterPayments.id, paymentId));

    if (result.kind === "rejected") {
      await transaction.insert(auditLogs).values({
        actorUserId,
        action: "customer_meter_payment.stk_push_rejected",
        entityType: "customer_meter_payment",
        entityId: paymentId,
        oldValues: { status: "PENDING" },
        newValues: { status: "FAILED" },
        createdAt: new Date(),
      });
    }

    return result.kind === "accepted" ? "PENDING" : "FAILED";
  });
}

export async function initiateStkPush(
  sessionToken: string,
  invoiceId: string,
  idempotencyKey: string,
  input: StkPushInput,
  config: DarajaSandboxConfig | null,
  sender: StkPushSender = sendDarajaStkPush,
): Promise<StkPushInitiationResult> {
  if (
    !UUID_PATTERN.test(invoiceId) ||
    !UUID_PATTERN.test(idempotencyKey) ||
    !/^\d+$/u.test(input.amount) ||
    BigInt(input.amount) < BigInt(1) ||
    BigInt(input.amount) > BigInt(150_000) ||
    !/^254[17]\d{8}$/u.test(input.phoneNumber)
  ) {
    throw new Error("The STK Push input was not normalized.");
  }

  const reservation = await reserveStkPush(
    sessionToken,
    invoiceId,
    idempotencyKey,
    input,
    config,
  );
  if (reservation.kind === "existing") {
    return {
      kind: "success",
      attempt: reservation.attempt,
      replayed: true,
      sessionPolicy: reservation.sessionPolicy,
    };
  }
  if (reservation.kind !== "ready") return reservation;

  const providerResult = await sender(
    reservation.config,
    reservation.providerRequest,
  );
  const status = await saveProviderResult(
    reservation.attempt.paymentId,
    reservation.actorUserId,
    providerResult,
  );

  if (providerResult.kind === "rejected" && status === "FAILED") {
    return { kind: "provider-rejected" };
  }
  if (providerResult.kind === "ambiguous" && status === "PENDING") {
    return { kind: "provider-ambiguous" };
  }

  return {
    kind: "success",
    attempt: { ...reservation.attempt, status },
    replayed: false,
    sessionPolicy: reservation.sessionPolicy,
  };
}

export type StkPushCallbackResult =
  | { kind: "settled"; outstandingAmount: string }
  | { kind: "receipt-attached" }
  | { kind: "failed" }
  | { kind: "duplicate" }
  | { kind: "unmatched" }
  | { kind: "retryable" };

type StkPushQuery = (
  config: DarajaSandboxConfig,
  request: DarajaStkQueryRequest,
) => Promise<DarajaStkQueryResult>;

export type StkPushStatusCheckResult =
  | {
      kind: "provider-failed";
      failureReason: StkPushFailureReason;
      failureMessage: string;
      sessionPolicy: SessionPolicy;
    }
  | {
      kind: "provider-completed";
      outstandingAmount: string;
      sessionPolicy: SessionPolicy;
    }
  | { kind: "provider-ambiguous" }
  | { kind: "provider-unavailable" }
  | { kind: "not-queryable" }
  | {
      kind: "already-terminal";
      status: PaymentStatus;
      sessionPolicy: SessionPolicy;
    }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "payment-not-found" };

type StkPushStatusCheckReservation =
  | {
      kind: "ready";
      checkoutRequestId: string;
      merchantRequestId: string;
      actorUserId: string;
      statusCheckId: string;
      config: DarajaSandboxConfig;
      sessionPolicy: SessionPolicy;
    }
  | Exclude<StkPushStatusCheckResult, {
      kind:
        | "provider-failed"
        | "provider-completed"
        | "provider-ambiguous"
    }>;

export async function checkStkPushStatus(
  sessionToken: string,
  invoiceId: string,
  paymentId: string,
  config: DarajaSandboxConfig | null,
  query: StkPushQuery = queryDarajaStkPush,
): Promise<StkPushStatusCheckResult> {
  if (!UUID_PATTERN.test(invoiceId) || !UUID_PATTERN.test(paymentId)) {
    return { kind: "payment-not-found" };
  }

  const reservation: StkPushStatusCheckReservation = await db.transaction(
    async (transaction) => {
      const authorization = await authorizePaymentRecorder(
        transaction,
        sessionToken,
        new Date(),
      );
      if (authorization.kind !== "authorized") return authorization;

      const [payment] = await transaction
        .select({
          status: customerMeterPayments.status,
          checkoutRequestId: customerMeterPayments.checkoutRequestId,
          merchantRequestId: customerMeterPayments.merchantRequestId,
        })
        .from(customerMeterPayments)
        .where(
          and(
            eq(customerMeterPayments.id, paymentId),
            eq(customerMeterPayments.requestedBillingId, invoiceId),
            eq(customerMeterPayments.paymentMethod, "mpesa"),
          ),
        )
        .limit(1)
        .for("update");
      if (!payment) return { kind: "payment-not-found" };

      if (payment.status !== "PENDING") {
        if (
          payment.status !== "COMPLETED" &&
          payment.status !== "FAILED" &&
          payment.status !== "REVERSED"
        ) {
          throw new Error("The STK payment has an unsupported status.");
        }
        return {
          kind: "already-terminal",
          status: payment.status,
          sessionPolicy: authorization.policy,
        };
      }

      if (!payment.checkoutRequestId || !payment.merchantRequestId) {
        return { kind: "not-queryable" };
      }
      if (!config) return { kind: "provider-unavailable" };

      const [lastCheck] = await transaction
        .select({
          attemptNumber: customerMeterPaymentStatusChecks.attemptNumber,
        })
        .from(customerMeterPaymentStatusChecks)
        .where(
          and(
            eq(customerMeterPaymentStatusChecks.paymentId, paymentId),
            eq(customerMeterPaymentStatusChecks.checkType, "STK_QUERY"),
          ),
        )
        .orderBy(desc(customerMeterPaymentStatusChecks.createdAt))
        .limit(1);
      const [statusCheck] = await transaction
        .insert(customerMeterPaymentStatusChecks)
        .values({
          paymentId,
          requestedByUserId: authorization.actorId,
          checkType: "STK_QUERY",
          attemptNumber: (lastCheck?.attemptNumber ?? 0) + 1,
        })
        .returning({ id: customerMeterPaymentStatusChecks.id });
      if (!statusCheck) {
        throw new Error("The STK status check could not be recorded.");
      }

      return {
        kind: "ready",
        checkoutRequestId: payment.checkoutRequestId,
        merchantRequestId: payment.merchantRequestId,
        actorUserId: authorization.actorId,
        statusCheckId: statusCheck.id,
        config,
        sessionPolicy: authorization.policy,
      };
    },
  );
  if (reservation.kind !== "ready") return reservation;

  const providerResult = await query(reservation.config, {
    checkoutRequestId: reservation.checkoutRequestId,
    merchantRequestId: reservation.merchantRequestId,
  });
  if (providerResult.kind === "ambiguous") {
    await db
      .update(customerMeterPaymentStatusChecks)
      .set({
        status: "UNCERTAIN",
        resultDescription: "Daraja did not return a confirmed final result.",
        updatedAt: new Date(),
        processedAt: new Date(),
      })
      .where(eq(customerMeterPaymentStatusChecks.id, reservation.statusCheckId));
    return { kind: "provider-ambiguous" };
  }
  if (providerResult.kind === "completed") {
    const settlement = await applyStkPushQueryResult(
      paymentId,
      {
        checkoutRequestId: reservation.checkoutRequestId,
        merchantRequestId: reservation.merchantRequestId,
        receiptNumber: null,
      },
      providerResult,
      "stk_query",
    );
    await db
      .update(customerMeterPaymentStatusChecks)
      .set({
        status: "COMPLETED",
        updatedAt: new Date(),
        processedAt: new Date(),
      })
      .where(eq(customerMeterPaymentStatusChecks.id, reservation.statusCheckId));
    if (settlement.kind !== "settled") {
      return { kind: "provider-ambiguous" };
    }
    return {
      kind: "provider-completed",
      outstandingAmount: settlement.outstandingAmount,
      sessionPolicy: reservation.sessionPolicy,
    };
  }

  return db.transaction(async (transaction) => {
    const [payment] = await transaction
      .select({
        status: customerMeterPayments.status,
        checkoutRequestId: customerMeterPayments.checkoutRequestId,
        merchantRequestId: customerMeterPayments.merchantRequestId,
      })
      .from(customerMeterPayments)
      .where(eq(customerMeterPayments.id, paymentId))
      .limit(1)
      .for("update");
    if (!payment) {
      throw new Error("The STK payment could not be found after status query.");
    }

    if (
      payment.status !== "PENDING" ||
      payment.checkoutRequestId !== reservation.checkoutRequestId ||
      payment.merchantRequestId !== reservation.merchantRequestId
    ) {
      if (
        payment.status === "COMPLETED" ||
        payment.status === "FAILED" ||
        payment.status === "REVERSED"
      ) {
        return {
          kind: "already-terminal",
          status: payment.status,
          sessionPolicy: reservation.sessionPolicy,
        } as const;
      }
      return { kind: "provider-ambiguous" } as const;
    }

    const now = new Date();
    const failureMessage = getStkPushFailureMessage(
      providerResult.failureReason,
    );
    await transaction
      .update(customerMeterPayments)
      .set({ status: "FAILED", updatedAt: now })
      .where(eq(customerMeterPayments.id, paymentId));
    await transaction
      .update(customerMeterPaymentStatusChecks)
      .set({
        status: "FAILED",
        resultCode: String(providerResult.resultCode),
        resultDescription: failureMessage,
        updatedAt: now,
        processedAt: now,
      })
      .where(eq(customerMeterPaymentStatusChecks.id, reservation.statusCheckId));
    await transaction.insert(auditLogs).values({
      actorUserId: reservation.actorUserId,
      action: "customer_meter_payment.stk_push_failed",
      entityType: "customer_meter_payment",
      entityId: paymentId,
      oldValues: { status: "PENDING" },
      newValues: {
        status: "FAILED",
        resolution: "daraja_status_query",
        resultCode: String(providerResult.resultCode),
        failureReason: providerResult.failureReason,
      },
      createdAt: now,
    });

    return {
      kind: "provider-failed",
      failureReason: providerResult.failureReason,
      failureMessage,
      sessionPolicy: reservation.sessionPolicy,
    } as const;
  });
}

export async function applyStkPushQueryResult(
  paymentId: string,
  callback: Pick<
    StkPushCallback,
    "checkoutRequestId" | "merchantRequestId" | "receiptNumber"
  >,
  result: Exclude<DarajaStkQueryResult, { kind: "ambiguous" }>,
  source: "callback" | "stk_query" | "receipt_lookup" = "callback",
): Promise<StkPushCallbackResult> {
  const now = new Date();

  return db.transaction(async (transaction) => {
    const [paymentSnapshot] = await transaction
      .select({
        requestedBillingId: customerMeterPayments.requestedBillingId,
      })
      .from(customerMeterPayments)
      .where(eq(customerMeterPayments.id, paymentId))
      .limit(1);
    if (
      !paymentSnapshot ||
      paymentSnapshot.requestedBillingId === null
    ) {
      throw new Error("The STK payment has no invoice target.");
    }

    const [invoice] = await transaction
      .select({
        id: customerMeterBillings.id,
        customerMeterAccountId: customerMeterBillings.customerMeterAccountId,
        meterReadingId: customerMeterBillings.meterReadingId,
        totalAmount: customerMeterBillings.totalAmount,
        status: customerMeterBillings.status,
      })
      .from(customerMeterBillings)
      .where(eq(customerMeterBillings.id, paymentSnapshot.requestedBillingId))
      .limit(1)
      .for("update");
    if (!invoice) {
      throw new Error("The STK payment refers to a missing invoice.");
    }

    const [reading] = await transaction
      .select({ meterAssignmentId: meterReadings.meterAssignmentId })
      .from(meterReadings)
      .where(eq(meterReadings.id, invoice.meterReadingId))
      .limit(1)
      .for("update");
    if (!reading) {
      throw new Error("The invoice refers to a missing meter reading.");
    }

    const [assignment] = await transaction
      .select({
        id: meterAssignments.id,
        customerMeterAccountId: meterAssignments.customerMeterAccountId,
      })
      .from(meterAssignments)
      .where(eq(meterAssignments.id, reading.meterAssignmentId))
      .limit(1)
      .for("update");
    if (!assignment) {
      throw new Error("The invoice reading refers to a missing meter assignment.");
    }

    const [account] = await transaction
      .select({
        id: customerMeterAccounts.id,
      })
      .from(customerMeterAccounts)
      .where(eq(customerMeterAccounts.id, invoice.customerMeterAccountId))
      .limit(1)
      .for("update");
    if (!account) {
      throw new Error("The invoice refers to a missing service account.");
    }

    const [payment] = await transaction
      .select({
        id: customerMeterPayments.id,
        status: customerMeterPayments.status,
        customerMeterAccountId: customerMeterPayments.customerMeterAccountId,
        requestedBillingId: customerMeterPayments.requestedBillingId,
        checkoutRequestId: customerMeterPayments.checkoutRequestId,
        merchantRequestId: customerMeterPayments.merchantRequestId,
        amount: customerMeterPayments.amount,
        externalReference: customerMeterPayments.externalReference,
      })
      .from(customerMeterPayments)
      .where(eq(customerMeterPayments.id, paymentId))
      .limit(1)
      .for("update");
    if (!payment) {
      throw new Error("The pending STK payment could not be found.");
    }
    if (
      payment.checkoutRequestId !== callback.checkoutRequestId ||
      payment.merchantRequestId !== callback.merchantRequestId ||
      payment.requestedBillingId !== invoice.id ||
      payment.customerMeterAccountId !== account.id ||
      assignment.customerMeterAccountId !== account.id
    ) {
      return { kind: "unmatched" };
    }
    if (payment.status === "COMPLETED") {
      if (
        result.kind === "completed" &&
        callback.receiptNumber &&
        payment.externalReference === null
      ) {
        await transaction
          .update(customerMeterPayments)
          .set({
            externalReference: callback.receiptNumber,
            updatedAt: now,
          })
          .where(eq(customerMeterPayments.id, payment.id));
        await transaction.insert(auditLogs).values({
          actorUserId: null,
          action: "customer_meter_payment.stk_push_receipt_attached",
          entityType: "customer_meter_payment",
          entityId: payment.id,
          oldValues: { externalReference: null },
          newValues: {
            externalReference: callback.receiptNumber,
            source,
          },
          createdAt: now,
        });
        return { kind: "receipt-attached" };
      }
      return { kind: "duplicate" };
    }
    if (payment.status !== "PENDING") {
      if (
        payment.status === "FAILED" ||
        payment.status === "REVERSED"
      ) {
        return { kind: "duplicate" };
      }
      throw new Error("The STK payment has an unsupported status.");
    }

    if (result.kind === "failed") {
      await transaction
        .update(customerMeterPayments)
        .set({ status: "FAILED", updatedAt: now })
        .where(eq(customerMeterPayments.id, payment.id));
      const failureMessage = getStkPushFailureMessage(result.failureReason);
      if (source === "callback") {
        const [lastCheck] = await transaction
          .select({
            attemptNumber: customerMeterPaymentStatusChecks.attemptNumber,
          })
          .from(customerMeterPaymentStatusChecks)
          .where(
            and(
              eq(customerMeterPaymentStatusChecks.paymentId, payment.id),
              eq(customerMeterPaymentStatusChecks.checkType, "STK_QUERY"),
            ),
          )
          .orderBy(desc(customerMeterPaymentStatusChecks.createdAt))
          .limit(1);
        const [callbackCheck] = await transaction
          .insert(customerMeterPaymentStatusChecks)
          .values({
            paymentId: payment.id,
            checkType: "STK_QUERY",
            status: "FAILED",
            attemptNumber: (lastCheck?.attemptNumber ?? 0) + 1,
            resultCode: String(result.resultCode),
            resultDescription: failureMessage,
            processedAt: now,
          })
          .returning({ id: customerMeterPaymentStatusChecks.id });
        if (!callbackCheck) {
          throw new Error("The callback failure status could not be recorded.");
        }
      }
      await transaction.insert(auditLogs).values({
        actorUserId: null,
        action: "customer_meter_payment.stk_push_failed",
        entityType: "customer_meter_payment",
        entityId: payment.id,
        oldValues: { status: "PENDING" },
        newValues: {
          status: "FAILED",
          resultCode: String(result.resultCode),
          failureReason: result.failureReason,
          source,
        },
        createdAt: now,
      });
      return { kind: "failed" };
    }

    const paymentAmount = moneyToCents(payment.amount);
    if (paymentAmount === null || paymentAmount <= BigInt(0)) {
      throw new Error("The pending STK payment has an invalid amount.");
    }

    let allocationCents = BigInt(0);
    if (invoice.status !== "CANCELLED") {
      const currentSettlement = await getInvoiceSettlement(
        transaction,
        invoice.id,
      );
      const currentBalance = calculateInvoiceBalance(
        invoice.totalAmount,
        currentSettlement,
      );
      const outstandingCents =
        currentBalance.outstandingCents > BigInt(0)
          ? currentBalance.outstandingCents
          : BigInt(0);
      allocationCents =
        paymentAmount < outstandingCents ? paymentAmount : outstandingCents;
    }
    const creditCents = paymentAmount - allocationCents;

    await transaction
      .update(customerMeterPayments)
      .set({
        status: "COMPLETED",
        paidAt: now,
        externalReference: callback.receiptNumber,
        updatedAt: now,
      })
      .where(eq(customerMeterPayments.id, payment.id));

    if (allocationCents > BigInt(0)) {
      await transaction.insert(customerMeterPaymentAllocations).values({
        paymentId: payment.id,
        billingId: invoice.id,
        customerMeterAccountId: account.id,
        allocatedAmount: centsToMoney(allocationCents),
        createdBy: null,
        createdAt: now,
      });
    }

    if (creditCents > BigInt(0)) {
      await transaction.insert(customerAccountCreditEntries).values({
        customerMeterAccountId: account.id,
        creditScope: "METER_ASSIGNMENT",
        meterAssignmentId: assignment.id,
        entryType: "PAYMENT_CREDIT",
        amount: centsToMoney(creditCents),
        paymentId: payment.id,
        idempotencyKey: `payment-credit:${payment.id}`,
        createdBy: null,
        createdAt: now,
      });
    }

    let invoiceStatus: "UNPAID" | "PARTIALLY_PAID" | "PAID" | "CANCELLED" =
      "CANCELLED";
    let remainingCents = BigInt(0);
    if (invoice.status !== "CANCELLED") {
      const updatedSettlement = await getInvoiceSettlement(
        transaction,
        invoice.id,
      );
      const updatedBalance = calculateInvoiceBalance(
        invoice.totalAmount,
        updatedSettlement,
      );
      remainingCents =
        updatedBalance.outstandingCents > BigInt(0)
          ? updatedBalance.outstandingCents
          : BigInt(0);
      invoiceStatus = getStoredInvoiceStatus(
        updatedBalance.outstandingCents,
        updatedBalance.settledCents,
      );
      await transaction
        .update(customerMeterBillings)
        .set({ status: invoiceStatus, updatedAt: now })
        .where(eq(customerMeterBillings.id, invoice.id));
    }

    await transaction.insert(auditLogs).values({
      actorUserId: null,
      action: "customer_meter_payment.stk_push_completed",
      entityType: "customer_meter_payment",
      entityId: payment.id,
      oldValues: { status: "PENDING" },
      newValues: {
        status: "COMPLETED",
        invoiceId: invoice.id,
        receiptNumber: callback.receiptNumber,
        source,
        amount: payment.amount,
        allocatedAmount: centsToMoney(allocationCents),
        meterCreditCreated: centsToMoney(creditCents),
        invoiceStatus,
      },
      createdAt: now,
    });

    return {
      kind: "settled",
      outstandingAmount: centsToMoney(remainingCents),
    };
  });
}

export async function processStkPushCallback(
  callback: StkPushCallback,
  config: DarajaSandboxConfig | null,
  query: StkPushQuery = queryDarajaStkPush,
): Promise<StkPushCallbackResult> {
  const [payment] = await db
    .select({
      id: customerMeterPayments.id,
      status: customerMeterPayments.status,
      checkoutRequestId: customerMeterPayments.checkoutRequestId,
      merchantRequestId: customerMeterPayments.merchantRequestId,
      externalReference: customerMeterPayments.externalReference,
    })
    .from(customerMeterPayments)
    .where(
      and(
        eq(customerMeterPayments.checkoutRequestId, callback.checkoutRequestId),
        eq(customerMeterPayments.merchantRequestId, callback.merchantRequestId),
      ),
    )
    .limit(1);
  if (!payment) return { kind: "unmatched" };
  if (
    payment.status === "FAILED" ||
    payment.status === "REVERSED" ||
    (payment.status === "COMPLETED" &&
      (!callback.receiptNumber || payment.externalReference !== null))
  ) {
    return { kind: "duplicate" };
  }
  if (payment.status !== "PENDING" && payment.status !== "COMPLETED") {
    throw new Error("The STK payment has an unsupported status.");
  }
  if (
    !payment.checkoutRequestId ||
    !payment.merchantRequestId ||
    !config
  ) {
    return { kind: "retryable" };
  }

  const queryResult = await query(config, {
    checkoutRequestId: payment.checkoutRequestId,
    merchantRequestId: payment.merchantRequestId,
  });
  if (queryResult.kind === "ambiguous") return { kind: "retryable" };

  return applyStkPushQueryResult(payment.id, callback, queryResult);
}

const STK_RECONCILIATION_INITIAL_DELAY_MS = 2 * 60 * 1000;
const STK_RECONCILIATION_RETRY_DELAYS_MS = [
  2 * 60 * 1000,
  5 * 60 * 1000,
  15 * 60 * 1000,
] as const;
const STK_RECONCILIATION_MAX_ATTEMPTS =
  STK_RECONCILIATION_RETRY_DELAYS_MS.length + 1;
const STK_RECONCILIATION_BATCH_SIZE = 5;

export type StkReconciliationResult = {
  queried: number;
  completed: number;
  failed: number;
  uncertain: number;
};

type ReconciliationReservation = {
  paymentId: string;
  statusCheckId: string;
  checkoutRequestId: string;
  merchantRequestId: string;
};

export async function reconcilePendingStkPushes(
  config: DarajaSandboxConfig | null,
  query: StkPushQuery = queryDarajaStkPush,
  now: Date = new Date(),
): Promise<StkReconciliationResult> {
  const result: StkReconciliationResult = {
    queried: 0,
    completed: 0,
    failed: 0,
    uncertain: 0,
  };
  if (!config) return result;

  const eligibleBefore = new Date(
    now.getTime() - STK_RECONCILIATION_INITIAL_DELAY_MS,
  );
  const candidates = await db
    .select({ id: customerMeterPayments.id })
    .from(customerMeterPayments)
    .where(
      and(
        eq(customerMeterPayments.paymentMethod, "mpesa"),
        eq(customerMeterPayments.status, "PENDING"),
        isNotNull(customerMeterPayments.checkoutRequestId),
        isNotNull(customerMeterPayments.merchantRequestId),
        lte(customerMeterPayments.createdAt, eligibleBefore),
      ),
    )
    .orderBy(customerMeterPayments.createdAt)
    .limit(50);

  for (const candidate of candidates) {
    if (result.queried >= STK_RECONCILIATION_BATCH_SIZE) break;

    const reservation = await db.transaction(
      async (transaction): Promise<ReconciliationReservation | null> => {
        const [payment] = await transaction
          .select({
            id: customerMeterPayments.id,
            status: customerMeterPayments.status,
            checkoutRequestId: customerMeterPayments.checkoutRequestId,
            merchantRequestId: customerMeterPayments.merchantRequestId,
            createdAt: customerMeterPayments.createdAt,
          })
          .from(customerMeterPayments)
          .where(eq(customerMeterPayments.id, candidate.id))
          .limit(1)
          .for("update");
        if (
          !payment ||
          payment.status !== "PENDING" ||
          !payment.checkoutRequestId ||
          !payment.merchantRequestId
        ) {
          return null;
        }

        const [lastCheck] = await transaction
          .select({
            id: customerMeterPaymentStatusChecks.id,
            attemptNumber: customerMeterPaymentStatusChecks.attemptNumber,
            createdAt: customerMeterPaymentStatusChecks.createdAt,
          })
          .from(customerMeterPaymentStatusChecks)
          .where(
            and(
              eq(customerMeterPaymentStatusChecks.paymentId, payment.id),
              eq(customerMeterPaymentStatusChecks.checkType, "STK_QUERY"),
            ),
          )
          .orderBy(desc(customerMeterPaymentStatusChecks.createdAt))
          .limit(1);
        const nextAttemptNumber = (lastCheck?.attemptNumber ?? 0) + 1;
        if (nextAttemptNumber > STK_RECONCILIATION_MAX_ATTEMPTS) {
          return null;
        }

        const dueAt = lastCheck
          ? new Date(
              lastCheck.createdAt.getTime() +
                STK_RECONCILIATION_RETRY_DELAYS_MS[
                  lastCheck.attemptNumber - 1
                ]!,
            )
          : new Date(
              payment.createdAt.getTime() +
                STK_RECONCILIATION_INITIAL_DELAY_MS,
            );
        if (now < dueAt) return null;

        const [statusCheck] = await transaction
          .insert(customerMeterPaymentStatusChecks)
          .values({
            paymentId: payment.id,
            checkType: "STK_QUERY",
            attemptNumber: nextAttemptNumber,
          })
          .returning({ id: customerMeterPaymentStatusChecks.id });
        if (!statusCheck) {
          throw new Error("The scheduled STK status check could not be recorded.");
        }

        return {
          paymentId: payment.id,
          statusCheckId: statusCheck.id,
          checkoutRequestId: payment.checkoutRequestId,
          merchantRequestId: payment.merchantRequestId,
        };
      },
    );
    if (!reservation) continue;

    result.queried += 1;
    const providerResult = await query(config, {
      checkoutRequestId: reservation.checkoutRequestId,
      merchantRequestId: reservation.merchantRequestId,
    });

    if (providerResult.kind === "ambiguous") {
      result.uncertain += 1;
      await db
        .update(customerMeterPaymentStatusChecks)
        .set({
          status: "UNCERTAIN",
          resultDescription: "Daraja did not return a confirmed final result.",
          updatedAt: now,
          processedAt: now,
        })
        .where(
          eq(
            customerMeterPaymentStatusChecks.id,
            reservation.statusCheckId,
          ),
        );
      continue;
    }

    if (providerResult.kind === "completed") {
      const settlement = await applyStkPushQueryResult(
        reservation.paymentId,
        {
          checkoutRequestId: reservation.checkoutRequestId,
          merchantRequestId: reservation.merchantRequestId,
          receiptNumber: null,
        },
        providerResult,
        "stk_query",
      );
      if (settlement.kind === "settled" || settlement.kind === "duplicate") {
        result.completed += 1;
        await db
          .update(customerMeterPaymentStatusChecks)
          .set({ status: "COMPLETED", updatedAt: now, processedAt: now })
          .where(
            eq(
              customerMeterPaymentStatusChecks.id,
              reservation.statusCheckId,
            ),
          );
      } else {
        result.uncertain += 1;
        await db
          .update(customerMeterPaymentStatusChecks)
          .set({
            status: "UNCERTAIN",
            resultDescription: "The local payment state changed during reconciliation.",
            updatedAt: now,
            processedAt: now,
          })
          .where(
            eq(
              customerMeterPaymentStatusChecks.id,
              reservation.statusCheckId,
            ),
          );
      }
      continue;
    }

    const failed = await db.transaction(async (transaction) => {
      const [payment] = await transaction
        .select({ status: customerMeterPayments.status })
        .from(customerMeterPayments)
        .where(eq(customerMeterPayments.id, reservation.paymentId))
        .limit(1)
        .for("update");
      if (!payment || payment.status !== "PENDING") return false;

      await transaction
        .update(customerMeterPayments)
        .set({ status: "FAILED", updatedAt: now })
        .where(
          and(
            eq(customerMeterPayments.id, reservation.paymentId),
            eq(customerMeterPayments.status, "PENDING"),
          ),
        );
      await transaction.insert(auditLogs).values({
        actorUserId: null,
        action: "customer_meter_payment.stk_push_failed",
        entityType: "customer_meter_payment",
        entityId: reservation.paymentId,
        oldValues: { status: "PENDING" },
        newValues: {
          status: "FAILED",
          resolution: "scheduled_daraja_status_query",
          resultCode: String(providerResult.resultCode),
          failureReason: providerResult.failureReason,
        },
        createdAt: now,
      });
      await transaction
        .update(customerMeterPaymentStatusChecks)
        .set({
          status: "FAILED",
          resultCode: String(providerResult.resultCode),
          resultDescription: getStkPushFailureMessage(
            providerResult.failureReason,
          ),
          updatedAt: now,
          processedAt: now,
        })
        .where(
          eq(
            customerMeterPaymentStatusChecks.id,
            reservation.statusCheckId,
          ),
        );
      return true;
    });
    if (failed) result.failed += 1;
    else result.uncertain += 1;
  }

  return result;
}
