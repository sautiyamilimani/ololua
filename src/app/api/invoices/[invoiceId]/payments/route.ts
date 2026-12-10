import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getApplicationOrigin, hasValidCsrfHeaders } from "@/lib/auth/csrf";
import { readJsonBody } from "@/lib/auth/request";
import { errorResponse, successResponse } from "@/lib/auth/response";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "@/lib/auth/session-token";
import { parseRecordPaymentInput } from "@/lib/payments/input";
import { recordPayment } from "@/lib/payments/management";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[invoices.payments.create] Internal operation failed (${errorType}).`);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ invoiceId: string }> },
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
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The payment request is invalid.",
      );
    }

    const { invoiceId } = await context.params;
    const idempotencyKey = request.headers
      .get("idempotency-key")
      ?.trim()
      .toLowerCase();
    if (
      !UUID_PATTERN.test(invoiceId) ||
      !idempotencyKey ||
      !UUID_PATTERN.test(idempotencyKey)
    ) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The payment request is invalid.",
      );
    }

    const body = await readJsonBody(request);
    const input = body.ok ? parseRecordPaymentInput(body.value) : null;
    if (!input) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The payment request is invalid.",
      );
    }

    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }

    const result = await recordPayment(
      sessionToken,
      invoiceId,
      idempotencyKey,
      input,
    );
    if (result.kind === "unauthenticated") {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (result.kind === "forbidden") {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You are not allowed to record payments.",
      );
    }
    if (result.kind === "invoice-not-found") {
      return errorResponse(404, "INVOICE_NOT_FOUND", "The invoice was not found.");
    }
    if (result.kind === "invoice-not-payable") {
      return errorResponse(
        409,
        "INVOICE_NOT_PAYABLE",
        "This invoice cannot receive another payment.",
      );
    }
    if (result.kind === "invalid-request") {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The payment request is invalid.",
      );
    }
    if (result.kind === "duplicate-external-reference") {
      return errorResponse(
        409,
        "PAYMENT_REFERENCE_CONFLICT",
        "The payment reference has already been used.",
      );
    }
    if (result.kind === "idempotency-key-reused") {
      return errorResponse(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "This idempotency key was already used for a different request.",
      );
    }
    if (result.kind !== "success") {
      throw new Error("Payment recording returned an unexpected result.");
    }

    const response = successResponse(
      {
        payment: {
          id: result.paymentId,
          receiptNumber: result.receiptNumber,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          status: result.paymentStatus,
          paidAt: result.paidAt.toISOString(),
        },
        invoice: {
          id: result.invoiceId,
          allocatedAmount: result.allocatedAmount,
          outstandingAmount: result.outstandingAmount,
          status: result.invoiceStatus,
        },
        meterCreditCreated: result.unallocatedAmount,
      },
      result.replayed ? 200 : 201,
    );
    setSessionCookie(response, sessionToken, result.sessionPolicy);
    return response;
  } catch (error) {
    logUnexpectedFailure(error);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "The payment could not be recorded.",
    );
  }
}
