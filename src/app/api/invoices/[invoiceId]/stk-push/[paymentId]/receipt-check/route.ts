import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getApplicationOrigin, hasValidCsrfHeaders } from "@/lib/auth/csrf";
import { readJsonBody, isRecord } from "@/lib/auth/request";
import { errorResponse, successResponse } from "@/lib/auth/response";
import { renewActiveSession } from "@/lib/auth/session";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "@/lib/auth/session-token";
import { userHasPermission } from "@/lib/auth/permissions";
import { readDarajaTransactionStatusConfig } from "@/lib/payments/daraja";
import { startReceiptVerification } from "@/lib/payments/receipt-verification";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const RECEIPT_PATTERN = /^[A-Z0-9]{6,12}$/iu;

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[invoices.stk-push.receipt-check] Internal operation failed (${errorType}).`);
}

export async function POST(
  request: Request,
  context: {
    params: Promise<{ invoiceId: string; paymentId: string }>;
  },
): Promise<NextResponse> {
  try {
    const applicationOrigin = getApplicationOrigin();
    if (
      request.headers.get("origin") !== applicationOrigin ||
      !hasValidCsrfHeaders(request, applicationOrigin)
    ) {
      return errorResponse(403, "CSRF_FAILED", "The request could not be verified.");
    }
    if (
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return errorResponse(400, "VALIDATION_ERROR", "Enter a valid M-Pesa receipt.");
    }

    const { invoiceId, paymentId } = await context.params;
    if (!UUID_PATTERN.test(invoiceId) || !UUID_PATTERN.test(paymentId)) {
      return errorResponse(404, "NOT_FOUND", "The payment was not found.");
    }
    const body = await readJsonBody(request);
    if (
      !body.ok ||
      !isRecord(body.value) ||
      Object.keys(body.value).some((key) => key !== "receiptNumber") ||
      typeof body.value.receiptNumber !== "string"
    ) {
      return errorResponse(400, "VALIDATION_ERROR", "Enter a valid M-Pesa receipt.");
    }
    const receiptNumber = body.value.receiptNumber.trim().toUpperCase();
    if (!RECEIPT_PATTERN.test(receiptNumber)) {
      return errorResponse(400, "VALIDATION_ERROR", "Enter a valid M-Pesa receipt.");
    }

    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    const session = await renewActiveSession(sessionToken);
    if (!session) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }

    const hasPaymentPermission =
      session.user.accountType === "staff" &&
      (await userHasPermission(session.user.id, "payments.record"));
    const result = await startReceiptVerification(
      {
        userId: session.user.id,
        accountType: session.user.accountType,
      },
      invoiceId,
      paymentId,
      receiptNumber,
      readDarajaTransactionStatusConfig({
        CONSUMER_KEY: process.env.CONSUMER_KEY,
        CONSUMER_SECRET: process.env.CONSUMER_SECRET,
        PASSKEY: process.env.PASSKEY,
        SHORT_CODE: process.env.SHORT_CODE,
        CALLBACK_URL: process.env.CALLBACK_URL,
        TRANSACTION_STATUS_INITIATOR:
          process.env.TRANSACTION_STATUS_INITIATOR,
        TRANSACTION_STATUS_SECURITY_CREDENTIAL:
          process.env.TRANSACTION_STATUS_SECURITY_CREDENTIAL,
      }),
      hasPaymentPermission,
    );

    if (result.kind === "not-authorized") {
      return errorResponse(403, "FORBIDDEN", "You cannot check this payment.");
    }
    if (result.kind === "not-found") {
      return errorResponse(404, "NOT_FOUND", "The payment was not found.");
    }
    if (result.kind === "not-queryable") {
      return errorResponse(409, "PAYMENT_NOT_QUERYABLE", "This payment cannot be checked with a receipt.");
    }
    if (result.kind === "provider-unavailable") {
      return errorResponse(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Receipt verification is not configured.");
    }
    if (result.kind === "receipt-already-used") {
      return errorResponse(409, "RECEIPT_ALREADY_USED", "That receipt is already recorded.");
    }
    if (result.kind === "rate-limited") {
      return errorResponse(429, "RECEIPT_CHECK_LIMIT", "Wait before checking this receipt again.");
    }
    if (result.kind === "provider-rejected") {
      return errorResponse(502, "PAYMENT_PROVIDER_REJECTED", "Daraja did not accept the receipt check.");
    }

    const response = successResponse(
      {
        checkId: result.checkId,
        status: result.status,
        paymentStatus: "PENDING",
      },
      202,
    );
    setSessionCookie(response, sessionToken, session.policy);
    return response;
  } catch (error) {
    logUnexpectedFailure(error);
    return errorResponse(500, "INTERNAL_ERROR", "The receipt could not be checked.");
  }
}
