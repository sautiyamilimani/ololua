import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse, successResponse } from "@/lib/auth/response";
import { renewActiveSession } from "@/lib/auth/session";
import { userHasPermission } from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "@/lib/auth/session-token";
import { getReceiptVerificationStatus } from "@/lib/payments/receipt-verification";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export async function GET(
  _request: Request,
  context: {
    params: Promise<{ invoiceId: string; paymentId: string; checkId: string }>;
  },
): Promise<NextResponse> {
  try {
    const { invoiceId, paymentId, checkId } = await context.params;
    if (
      !UUID_PATTERN.test(invoiceId) ||
      !UUID_PATTERN.test(paymentId) ||
      !UUID_PATTERN.test(checkId)
    ) {
      return errorResponse(404, "NOT_FOUND", "The payment check was not found.");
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
    const result = await getReceiptVerificationStatus(
      {
        userId: session.user.id,
        accountType: session.user.accountType,
      },
      invoiceId,
      paymentId,
      checkId,
      hasPaymentPermission,
    );
    if (result.kind === "not-found") {
      return errorResponse(404, "NOT_FOUND", "The payment check was not found.");
    }

    const response = successResponse({
      check: { status: result.status },
      payment: {
        status: result.paymentStatus,
        receiptNumber: result.receiptNumber,
      },
      invoice: { outstandingAmount: result.outstandingAmount },
    });
    setSessionCookie(response, sessionToken, session.policy);
    return response;
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "The payment status could not be read.");
  }
}
