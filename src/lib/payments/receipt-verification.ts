import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerMeterAccounts,
  customerMeterBillings,
  customerMeterPaymentStatusChecks,
  customerMeterPayments,
  customerUserAccess,
} from "@/lib/db/schema";
import {
  calculateInvoiceBalance,
  getInvoiceSettlement,
} from "./invoice-settlement";
import {
  requestDarajaTransactionStatus,
  type DarajaSandboxConfig,
  type DarajaStkQueryRequest,
  type DarajaStkQueryResult,
  type DarajaTransactionStatusConfig,
} from "./daraja";
import { applyStkPushQueryResult } from "./stk-push";
import { moneyToCents, centsToMoney } from "./state";

type StatusCheckQuery = (
  config: DarajaSandboxConfig,
  request: DarajaStkQueryRequest,
) => Promise<DarajaStkQueryResult>;

type AccessContext = {
  userId: string;
  accountType: string;
};

function hashCallbackToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function callbackTokensMatch(
  storedHash: string | null,
  suppliedToken: string,
): boolean {
  if (!storedHash || !/^[a-f0-9]{64}$/u.test(storedHash)) return false;
  const expected = Buffer.from(storedHash, "hex");
  const supplied = Buffer.from(hashCallbackToken(suppliedToken), "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function parseProviderCode(value: unknown): number | null {
  const code =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/u.test(value)
        ? Number(value)
        : Number.NaN;
  return Number.isSafeInteger(code) && code >= 0 ? code : null;
}

function readResultParameter(
  parameters: unknown,
  names: readonly string[],
): string | null {
  if (
    typeof parameters !== "object" ||
    parameters === null ||
    Array.isArray(parameters)
  ) {
    return null;
  }
  const record = parameters as Record<string, unknown>;
  const items = record.ResultParameter;
  if (!Array.isArray(items) || items.length > 64) return null;
  for (const item of items) {
    if (
      typeof item !== "object" ||
      item === null ||
      Array.isArray(item)
    ) {
      continue;
    }
    const parameter = item as Record<string, unknown>;
    if (
      typeof parameter.Key === "string" &&
      names.includes(parameter.Key) &&
      (typeof parameter.Value === "string" ||
        typeof parameter.Value === "number")
    ) {
      return String(parameter.Value);
    }
  }
  return null;
}

function parseProviderTransactionDate(value: string | null): Date | null {
  if (!value || !/^\d{14}$/u.test(value)) return null;
  const date = new Date(
    `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12, 14)}+03:00`,
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

async function customerHasPaymentAccess(
  transaction: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string,
  customerId: string,
): Promise<boolean> {
  const [access] = await transaction
    .select({ id: customerUserAccess.id })
    .from(customerUserAccess)
    .where(
      and(
        eq(customerUserAccess.userId, userId),
        eq(customerUserAccess.customerId, customerId),
        isNull(customerUserAccess.revokedAt),
      ),
    )
    .limit(1);
  return access !== undefined;
}

export type ReceiptVerificationStartResult =
  | {
      kind: "accepted" | "existing";
      checkId: string;
      status: "PENDING" | "COMPLETED" | "FAILED" | "UNCERTAIN";
    }
  | { kind: "not-authorized" }
  | { kind: "not-found" }
  | { kind: "not-queryable" }
  | { kind: "provider-unavailable" }
  | { kind: "receipt-already-used" }
  | { kind: "rate-limited" }
  | { kind: "provider-rejected" };

type ReceiptCheckReservation = {
  id: string;
  token: string;
  paymentId: string;
  checkoutRequestId: string;
  merchantRequestId: string;
  amount: string;
  phoneNumber: string | null;
  conversationId: string | null;
  receiptNumber: string;
};

export async function startReceiptVerification(
  access: AccessContext,
  invoiceId: string,
  paymentId: string,
  receiptNumber: string,
  config: DarajaTransactionStatusConfig | null,
  hasPaymentPermission: boolean,
): Promise<ReceiptVerificationStartResult> {
  if (access.accountType === "staff" && !hasPaymentPermission) {
    return { kind: "not-authorized" };
  }

  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const reservation = await db.transaction(
    async (transaction): Promise<
      | ReceiptCheckReservation
      | Exclude<
          ReceiptVerificationStartResult,
          { kind: "accepted" | "existing" }
        >
    > => {
      const [payment] = await transaction
        .select({
          id: customerMeterPayments.id,
          status: customerMeterPayments.status,
          amount: customerMeterPayments.amount,
          payerPhone: customerMeterPayments.payerPhone,
          requestedBillingId: customerMeterPayments.requestedBillingId,
          checkoutRequestId: customerMeterPayments.checkoutRequestId,
          merchantRequestId: customerMeterPayments.merchantRequestId,
          externalReference: customerMeterPayments.externalReference,
          customerId: customerMeterAccounts.customerId,
        })
        .from(customerMeterPayments)
        .innerJoin(
          customerMeterAccounts,
          eq(
            customerMeterPayments.customerMeterAccountId,
            customerMeterAccounts.id,
          ),
        )
        .where(
          and(
            eq(customerMeterPayments.id, paymentId),
            eq(customerMeterPayments.requestedBillingId, invoiceId),
            eq(customerMeterPayments.paymentMethod, "mpesa"),
          ),
        )
        .limit(1)
        .for("update");
      if (!payment) return { kind: "not-found" };

      if (
        access.accountType === "customer" &&
        !(await customerHasPaymentAccess(
          transaction,
          access.userId,
          payment.customerId,
        ))
      ) {
        return { kind: "not-found" };
      }

      if (
        (payment.status !== "PENDING" && payment.status !== "COMPLETED") ||
        (payment.status === "COMPLETED" && payment.externalReference !== null)
      ) {
        return { kind: "not-queryable" };
      }
      if (!payment.checkoutRequestId || !payment.merchantRequestId) {
        return { kind: "not-queryable" };
      }
      if (!config) return { kind: "provider-unavailable" };

      const [usedReceipt] = await transaction
        .select({ id: customerMeterPayments.id })
        .from(customerMeterPayments)
        .where(
          and(
            eq(customerMeterPayments.externalReference, receiptNumber),
          ),
        )
        .limit(1);
      if (usedReceipt && usedReceipt.id !== payment.id) {
        return { kind: "receipt-already-used" };
      }

      const [lastCheck] = await transaction
        .select({
          id: customerMeterPaymentStatusChecks.id,
          status: customerMeterPaymentStatusChecks.status,
          attemptNumber: customerMeterPaymentStatusChecks.attemptNumber,
          receiptNumber: customerMeterPaymentStatusChecks.receiptNumber,
          createdAt: customerMeterPaymentStatusChecks.createdAt,
        })
        .from(customerMeterPaymentStatusChecks)
        .where(
          and(
            eq(customerMeterPaymentStatusChecks.paymentId, payment.id),
            eq(customerMeterPaymentStatusChecks.checkType, "RECEIPT_LOOKUP"),
          ),
        )
        .orderBy(desc(customerMeterPaymentStatusChecks.createdAt))
        .limit(1);
      if (lastCheck?.receiptNumber === receiptNumber) {
        if (
          lastCheck.status === "PENDING" ||
          lastCheck.status === "COMPLETED"
        ) {
          return {
            kind: "existing",
            checkId: lastCheck.id,
            status: lastCheck.status,
          };
        }
        if (now.getTime() - lastCheck.createdAt.getTime() < 60_000) {
          return { kind: "rate-limited" };
        }
      }
      const attemptsForPayment = await transaction
        .select({ id: customerMeterPaymentStatusChecks.id })
        .from(customerMeterPaymentStatusChecks)
        .where(
          and(
            eq(customerMeterPaymentStatusChecks.paymentId, payment.id),
            eq(customerMeterPaymentStatusChecks.checkType, "RECEIPT_LOOKUP"),
          ),
        );
      if (attemptsForPayment.length >= 5) {
        return { kind: "rate-limited" };
      }

      const [check] = await transaction
        .insert(customerMeterPaymentStatusChecks)
        .values({
          paymentId: payment.id,
          requestedByUserId: access.userId,
          checkType: "RECEIPT_LOOKUP",
          status: "PENDING",
          receiptNumber,
          callbackTokenHash: hashCallbackToken(token),
          attemptNumber: attemptsForPayment.length + 1,
        })
        .returning({ id: customerMeterPaymentStatusChecks.id });
      if (!check) {
        throw new Error("The M-Pesa receipt verification could not be recorded.");
      }

      return {
        id: check.id,
        token,
        paymentId: payment.id,
        checkoutRequestId: payment.checkoutRequestId,
        merchantRequestId: payment.merchantRequestId,
        amount: payment.amount,
        phoneNumber: payment.payerPhone,
        conversationId: null,
        receiptNumber,
      };
    },
  );
  if (!("paymentId" in reservation)) return reservation;

  const resultOrigin = new URL(reservationUrlBase(config!.callbackUrl));
  const resultUrl = createCallbackUrl(
    resultOrigin,
    "/payments/transaction-status/result",
    reservation.id,
    reservation.token,
  );
  const queueTimeoutUrl = createCallbackUrl(
    resultOrigin,
    "/payments/transaction-status/timeout",
    reservation.id,
    reservation.token,
  );
  const providerResult = await requestDarajaTransactionStatus(
    config!,
    {
      receiptNumber: reservation.receiptNumber,
      resultUrl,
      queueTimeoutUrl,
    },
  );
  if (providerResult.kind === "rejected") {
    await db
      .update(customerMeterPaymentStatusChecks)
      .set({
        status: "FAILED",
        resultDescription: "Daraja rejected the receipt lookup request.",
        updatedAt: new Date(),
        processedAt: new Date(),
      })
      .where(eq(customerMeterPaymentStatusChecks.id, reservation.id));
    return { kind: "provider-rejected" };
  }
  if (providerResult.kind === "ambiguous") {
    return {
      kind: "accepted",
      checkId: reservation.id,
      status: "PENDING",
    };
  }

  await db
    .update(customerMeterPaymentStatusChecks)
    .set({
      conversationId: providerResult.conversationId,
      updatedAt: new Date(),
    })
    .where(eq(customerMeterPaymentStatusChecks.id, reservation.id));
  return {
    kind: "accepted",
    checkId: reservation.id,
    status: "PENDING",
  };
}

function reservationUrlBase(callbackUrl: string): string {
  return new URL(callbackUrl).origin;
}

function createCallbackUrl(
  origin: URL,
  path: string,
  checkId: string,
  token: string,
): string {
  const url = new URL(path, origin);
  url.searchParams.set("checkId", checkId);
  url.searchParams.set("token", token);
  return url.toString();
}

export type ReceiptVerificationCallbackResult =
  | { kind: "completed" | "failed" | "duplicate" | "unmatched" }
  | { kind: "retryable" };

export async function processReceiptVerificationCallback(
  checkId: string,
  token: string,
  body: unknown,
  config: DarajaSandboxConfig | null,
  queryStk: StatusCheckQuery,
): Promise<ReceiptVerificationCallbackResult> {
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    !("Result" in body)
  ) {
    return { kind: "unmatched" };
  }
  const result = (body as { Result?: unknown }).Result;
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    return { kind: "unmatched" };
  }
  const resultRecord = result as Record<string, unknown>;
  const resultCode = parseProviderCode(resultRecord.ResultCode);
  const originatorConversationId =
    typeof resultRecord.OriginatorConversationID === "string"
      ? resultRecord.OriginatorConversationID
      : null;
  const transactionId =
    typeof resultRecord.TransactionID === "string"
      ? resultRecord.TransactionID
      : null;
  const resultDescription =
    typeof resultRecord.ResultDesc === "string"
      ? resultRecord.ResultDesc.slice(0, 512)
      : "Daraja returned an invalid transaction status result.";

  const [statusCheck] = await db
    .select({
      paymentId: customerMeterPaymentStatusChecks.paymentId,
      status: customerMeterPaymentStatusChecks.status,
      receiptNumber: customerMeterPaymentStatusChecks.receiptNumber,
      callbackTokenHash: customerMeterPaymentStatusChecks.callbackTokenHash,
      conversationId: customerMeterPaymentStatusChecks.conversationId,
      createdAt: customerMeterPaymentStatusChecks.createdAt,
    })
    .from(customerMeterPaymentStatusChecks)
    .where(
      and(
        eq(customerMeterPaymentStatusChecks.id, checkId),
        eq(customerMeterPaymentStatusChecks.checkType, "RECEIPT_LOOKUP"),
      ),
    )
    .limit(1);
  if (
    !statusCheck ||
    !callbackTokensMatch(statusCheck.callbackTokenHash, token) ||
    Date.now() - statusCheck.createdAt.getTime() > 24 * 60 * 60 * 1000
  ) {
    return { kind: "unmatched" };
  }
  if (statusCheck.status === "COMPLETED" || statusCheck.status === "FAILED") {
    return { kind: "duplicate" };
  }

  const [payment] = await db
    .select({
      amount: customerMeterPayments.amount,
      payerPhone: customerMeterPayments.payerPhone,
      checkoutRequestId: customerMeterPayments.checkoutRequestId,
      merchantRequestId: customerMeterPayments.merchantRequestId,
      status: customerMeterPayments.status,
      externalReference: customerMeterPayments.externalReference,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, statusCheck.paymentId))
    .limit(1);
  if (!payment) return { kind: "unmatched" };

  const now = new Date();
  const saveResult = async (
    status: "FAILED" | "UNCERTAIN",
    description: string,
  ) => {
    await db
      .update(customerMeterPaymentStatusChecks)
      .set({
        status,
        resultCode: resultCode === null ? null : String(resultCode),
        resultDescription: description.slice(0, 512),
        updatedAt: now,
        processedAt: now,
      })
      .where(eq(customerMeterPaymentStatusChecks.id, checkId));
  };

  if (resultCode !== 0) {
    await saveResult("FAILED", resultDescription);
    return { kind: "failed" };
  }
  if (
    !statusCheck.receiptNumber ||
    transactionId !== statusCheck.receiptNumber ||
    (statusCheck.conversationId !== null &&
      originatorConversationId !== statusCheck.conversationId)
  ) {
    await saveResult("FAILED", "The receipt verification details did not match.");
    return { kind: "failed" };
  }

  const amountText = readResultParameter(resultRecord.ResultParameters, [
    "Amount",
    "TransactionAmount",
  ]);
  const actualAmount = amountText === null ? null : moneyToCents(amountText);
  const expectedAmount = moneyToCents(payment.amount);
  const phoneText = readResultParameter(resultRecord.ResultParameters, [
    "PhoneNumber",
    "MSISDN",
  ]);
  if (
    actualAmount === null ||
    expectedAmount === null ||
    actualAmount !== expectedAmount
  ) {
    await saveResult("FAILED", "The verified amount did not match the pending payment.");
    return { kind: "failed" };
  }
  if (phoneText !== null && payment.payerPhone !== null) {
    const normalizedPhone = normalizeProviderPhone(phoneText);
    if (!normalizedPhone || normalizedPhone !== payment.payerPhone) {
      await saveResult("FAILED", "The verified phone did not match the pending payment.");
      return { kind: "failed" };
    }
  }

  if (
    !config ||
    !payment.checkoutRequestId ||
    !payment.merchantRequestId
  ) {
    await saveResult("UNCERTAIN", "The STK attempt could not be independently checked.");
    return { kind: "retryable" };
  }
  const queryResult = await queryStk(config, {
    checkoutRequestId: payment.checkoutRequestId,
    merchantRequestId: payment.merchantRequestId,
  });
  if (queryResult.kind !== "completed") {
    await saveResult("UNCERTAIN", "Daraja could not independently confirm the STK attempt.");
    return queryResult.kind === "ambiguous"
      ? { kind: "retryable" }
      : { kind: "failed" };
  }
  if (
    payment.status === "COMPLETED" &&
    payment.externalReference !== null &&
    payment.externalReference !== statusCheck.receiptNumber
  ) {
    await saveResult("FAILED", "A different receipt is already recorded.");
    return { kind: "failed" };
  }

  const settlement = await applyStkPushQueryResult(
    statusCheck.paymentId,
    {
      checkoutRequestId: payment.checkoutRequestId,
      merchantRequestId: payment.merchantRequestId,
      receiptNumber: statusCheck.receiptNumber,
    },
    queryResult,
    "receipt_lookup",
  );
  if (
    settlement.kind !== "settled" &&
    settlement.kind !== "receipt-attached" &&
    settlement.kind !== "duplicate"
  ) {
    await saveResult("UNCERTAIN", "The verified payment could not be applied yet.");
    return { kind: "retryable" };
  }

  const transactionDate = parseProviderTransactionDate(
    readResultParameter(resultRecord.ResultParameters, [
      "TransactionDate",
      "InitiatedTime",
    ]),
  );
  await db
    .update(customerMeterPaymentStatusChecks)
    .set({
      status: "COMPLETED",
      resultCode: "0",
      resultDescription: "Receipt verified against the STK payment.",
      actualAmount: centsToMoney(actualAmount),
      actualPhone: phoneText,
      providerTransactionAt: transactionDate,
      updatedAt: now,
      processedAt: now,
    })
    .where(eq(customerMeterPaymentStatusChecks.id, checkId));

  return { kind: "completed" };
}

export async function markReceiptVerificationTimeout(
  checkId: string,
  token: string,
): Promise<boolean> {
  const [statusCheck] = await db
    .select({
      status: customerMeterPaymentStatusChecks.status,
      callbackTokenHash: customerMeterPaymentStatusChecks.callbackTokenHash,
      createdAt: customerMeterPaymentStatusChecks.createdAt,
    })
    .from(customerMeterPaymentStatusChecks)
    .where(
      and(
        eq(customerMeterPaymentStatusChecks.id, checkId),
        eq(customerMeterPaymentStatusChecks.checkType, "RECEIPT_LOOKUP"),
      ),
    )
    .limit(1);
  if (
    !statusCheck ||
    !callbackTokensMatch(statusCheck.callbackTokenHash, token) ||
    Date.now() - statusCheck.createdAt.getTime() > 24 * 60 * 60 * 1000
  ) {
    return false;
  }
  if (statusCheck.status !== "PENDING") return true;

  const now = new Date();
  await db
    .update(customerMeterPaymentStatusChecks)
    .set({
      status: "UNCERTAIN",
      resultDescription: "Daraja timed out while checking the receipt.",
      updatedAt: now,
      processedAt: now,
    })
    .where(
      and(
        eq(customerMeterPaymentStatusChecks.id, checkId),
        eq(customerMeterPaymentStatusChecks.status, "PENDING"),
      ),
    );
  return true;
}

function normalizeProviderPhone(value: string): string | null {
  const compact = value.trim().replace(/[\s()+-]/gu, "");
  const digits = compact.startsWith("0") ? `254${compact.slice(1)}` : compact;
  return /^254[17]\d{8}$/u.test(digits) ? digits : null;
}

export type ReceiptVerificationStatusResult =
  | {
      kind: "success";
      status: string;
      paymentStatus: string;
      outstandingAmount: string;
      receiptNumber: string | null;
    }
  | { kind: "not-found" };

export async function getReceiptVerificationStatus(
  access: AccessContext,
  invoiceId: string,
  paymentId: string,
  checkId: string,
  hasPaymentPermission: boolean,
): Promise<ReceiptVerificationStatusResult> {
  if (access.accountType === "staff" && !hasPaymentPermission) {
    return { kind: "not-found" };
  }

  return db.transaction(async (transaction) => {
    const [row] = await transaction
      .select({
        checkStatus: customerMeterPaymentStatusChecks.status,
        paymentId: customerMeterPayments.id,
        paymentStatus: customerMeterPayments.status,
        receiptNumber: customerMeterPayments.externalReference,
        requestedBillingId: customerMeterPayments.requestedBillingId,
        customerId: customerMeterAccounts.customerId,
        totalAmount: customerMeterBillings.totalAmount,
        invoiceStatus: customerMeterBillings.status,
      })
      .from(customerMeterPaymentStatusChecks)
      .innerJoin(
        customerMeterPayments,
        eq(
          customerMeterPaymentStatusChecks.paymentId,
          customerMeterPayments.id,
        ),
      )
      .innerJoin(
        customerMeterAccounts,
        eq(
          customerMeterPayments.customerMeterAccountId,
          customerMeterAccounts.id,
        ),
      )
      .innerJoin(
        customerMeterBillings,
        eq(
          customerMeterPayments.requestedBillingId,
          customerMeterBillings.id,
        ),
      )
      .where(
        and(
          eq(customerMeterPaymentStatusChecks.id, checkId),
          eq(customerMeterPaymentStatusChecks.paymentId, paymentId),
          eq(customerMeterPaymentStatusChecks.checkType, "RECEIPT_LOOKUP"),
          eq(customerMeterPayments.id, paymentId),
          eq(customerMeterBillings.id, invoiceId),
        ),
      )
      .limit(1);
    if (
      !row ||
      row.requestedBillingId !== invoiceId ||
      (access.accountType === "customer" &&
        !(await customerHasPaymentAccess(
          transaction,
          access.userId,
          row.customerId,
        )))
    ) {
      return { kind: "not-found" };
    }

    let outstandingAmount = "0.00";
    if (row.invoiceStatus !== "CANCELLED") {
      const balance = calculateInvoiceBalance(
        row.totalAmount,
        await getInvoiceSettlement(transaction, invoiceId),
      );
      outstandingAmount = centsToMoney(
        balance.outstandingCents > BigInt(0)
          ? balance.outstandingCents
          : BigInt(0),
      );
    }

    return {
      kind: "success",
      status: row.checkStatus,
      paymentStatus: row.paymentStatus,
      outstandingAmount,
      receiptNumber: row.receiptNumber,
    };
  });
}
