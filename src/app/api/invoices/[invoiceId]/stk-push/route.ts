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
import { initiateStkPush } from "@/lib/payments/stk-push";
import { parseStkPushInput } from "@/lib/payments/stk-push-input";
import {
  getDarajaConfigIssues,
  readDarajaConfig,
} from "@/lib/payments/daraja";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[invoices.stk-push.create] Internal operation failed (${errorType}).`);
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
        "The STK Push request is invalid.",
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
        "The STK Push request is invalid.",
      );
    }

    const body = await readJsonBody(request);
    const input = body.ok ? parseStkPushInput(body.value) : null;
    if (!input) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The STK Push request is invalid.",
      );
    }

    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }

    const darajaEnvironment = {
      CONSUMER_KEY: process.env.CONSUMER_KEY,
      CONSUMER_SECRET: process.env.CONSUMER_SECRET,
      PASSKEY: process.env.PASSKEY,
      SHORT_CODE: process.env.SHORT_CODE,
      CALLBACK_URL: process.env.CALLBACK_URL,
    };
    const result = await initiateStkPush(
      sessionToken,
      invoiceId,
      idempotencyKey,
      input,
      readDarajaConfig(darajaEnvironment),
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
    if (result.kind === "idempotency-key-reused") {
      return errorResponse(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "This idempotency key was already used for a different request.",
      );
    }
    if (result.kind === "payment-request-pending") {
      return errorResponse(
        409,
        "PAYMENT_REQUEST_PENDING",
        "An M-Pesa prompt is already pending for this invoice.",
      );
    }
    if (result.kind === "invoice-reference-unsupported") {
      return errorResponse(
        409,
        "INVOICE_REFERENCE_UNSUPPORTED",
        "This invoice cannot be referenced safely in an M-Pesa prompt.",
      );
    }
    if (result.kind === "provider-unavailable") {
      const issues = getDarajaConfigIssues(darajaEnvironment);
      console.error(
        `[invoices.stk-push.create] M-Pesa configuration unavailable: ${issues.join("; ") || "unknown configuration issue"}.`,
      );
      return errorResponse(
        503,
        "PAYMENT_PROVIDER_UNAVAILABLE",
        "M-Pesa configuration is unavailable. Check server logs for safe field diagnostics.",
      );
    }
    if (result.kind === "provider-rejected") {
      return errorResponse(
        502,
        "PAYMENT_PROVIDER_REJECTED",
        "M-Pesa did not accept the payment prompt.",
      );
    }
    if (result.kind === "provider-ambiguous") {
      return errorResponse(
        503,
        "PAYMENT_PROVIDER_UNAVAILABLE",
        "The prompt status is uncertain. Retry only with the same idempotency key.",
      );
    }
    if (result.kind !== "success") {
      throw new Error("STK Push initiation returned an unexpected result.");
    }

    const response = successResponse(
      {
        payment: {
          id: result.attempt.paymentId,
          status: result.attempt.status,
          amount: result.attempt.amount,
          phoneNumber: result.attempt.phoneNumber,
        },
        invoice: {
          id: result.attempt.invoiceId,
          outstandingAmount: result.attempt.outstandingAmount,
        },
      },
      result.replayed ? 200 : 202,
    );
    setSessionCookie(response, sessionToken, result.sessionPolicy);
    return response;
  } catch (error) {
    logUnexpectedFailure(error);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "The M-Pesa payment prompt could not be started.",
    );
  }
}
