import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getApplicationOrigin, hasValidCsrfHeaders } from "@/lib/auth/csrf";
import { errorResponse, successResponse } from "@/lib/auth/response";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "@/lib/auth/session-token";
import {
  getDarajaConfigIssues,
  readDarajaConfig,
} from "@/lib/payments/daraja";
import { checkStkPushStatus } from "@/lib/payments/stk-push";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[invoices.stk-push.check] Internal operation failed (${errorType}).`);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ invoiceId: string; paymentId: string }> },
): Promise<NextResponse> {
  try {
    const applicationOrigin = getApplicationOrigin();
    if (
      request.headers.get("origin") !== applicationOrigin ||
      !hasValidCsrfHeaders(request, applicationOrigin)
    ) {
      return errorResponse(403, "CSRF_FAILED", "The request could not be verified.");
    }

    const { invoiceId, paymentId } = await context.params;
    if (!UUID_PATTERN.test(invoiceId) || !UUID_PATTERN.test(paymentId)) {
      return errorResponse(404, "NOT_FOUND", "The payment was not found.");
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
    const result = await checkStkPushStatus(
      sessionToken,
      invoiceId,
      paymentId,
      readDarajaConfig(darajaEnvironment),
    );
    if (result.kind === "unauthenticated") {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (result.kind === "forbidden") {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You are not allowed to check payment status.",
      );
    }
    if (result.kind === "payment-not-found") {
      return errorResponse(404, "NOT_FOUND", "The payment was not found.");
    }
    if (result.kind === "provider-unavailable") {
      const issues = getDarajaConfigIssues(darajaEnvironment);
      console.error(
        `[invoices.stk-push.check] M-Pesa configuration unavailable: ${issues.join("; ") || "unknown configuration issue"}.`,
      );
      return errorResponse(
        503,
        "PAYMENT_PROVIDER_UNAVAILABLE",
        "M-Pesa configuration is unavailable.",
      );
    }
    if (result.kind === "provider-ambiguous") {
      return errorResponse(
        503,
        "PAYMENT_PROVIDER_UNAVAILABLE",
        "Daraja could not confirm the status. The attempt remains pending; do not retry it yet.",
      );
    }
    if (result.kind === "not-queryable") {
      return errorResponse(
        409,
        "PAYMENT_REQUEST_PENDING",
        "This pending attempt has no Daraja reference to query. Do not retry until its status is verified.",
      );
    }

    const providerStatus =
      result.kind === "provider-failed"
        ? "FAILED"
        : result.kind === "provider-completed"
          ? "COMPLETED"
          : null;
    const paymentStatus =
      result.kind === "provider-failed"
        ? "FAILED"
        : result.kind === "already-terminal"
          ? result.status
          : "PENDING";

    const response = successResponse(
      {
        payment: {
          id: paymentId,
          status: paymentStatus,
        },
        providerStatus,
        failureMessage:
          result.kind === "provider-failed" ? result.failureMessage : null,
      },
    );
    setSessionCookie(response, sessionToken, result.sessionPolicy);
    return response;
  } catch (error) {
    logUnexpectedFailure(error);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "The M-Pesa payment status could not be checked.",
    );
  }
}
