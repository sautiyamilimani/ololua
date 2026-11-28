import { cookies } from "next/headers";
import { after, NextResponse } from "next/server";
import { getApplicationOrigin, hasValidCsrfHeaders } from "@/lib/auth/csrf";
import { readJsonBody } from "@/lib/auth/request";
import { errorResponse, successResponse } from "@/lib/auth/response";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "@/lib/auth/session-token";
import { parseCorrectMeterReadingInput } from "@/lib/meter-readings/input";
import { correctMeterReading } from "@/lib/meter-readings/correction";
import { isEmailOutboxSendingEnabled } from "@/lib/email/outbox-config";
import { sendPendingOutboxEmails } from "@/lib/email/outbox-delivery";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function logEmailDeliveryFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(
    `[meter-readings.correct] Deferred email delivery failed (${errorType}).`,
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ readingId: string }> },
): Promise<NextResponse> {
  try {
    if (!hasValidCsrfHeaders(request, getApplicationOrigin())) {
      return errorResponse(403, "CSRF_FAILED", "The request could not be verified.");
    }
    if (
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The meter reading correction request is invalid.",
      );
    }

    const { readingId } = await context.params;
    if (!UUID_PATTERN.test(readingId)) {
      return errorResponse(400, "VALIDATION_ERROR", "The meter reading ID is invalid.");
    }

    const body = await readJsonBody(request);
    const input = body.ok ? parseCorrectMeterReadingInput(body.value) : null;
    if (!input) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "Provide a valid current reading, correction reason, and idempotency key.",
      );
    }

    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }

    const result = await correctMeterReading(sessionToken, readingId, input);
    if (result.kind === "unauthenticated") {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (result.kind === "forbidden") {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You do not have permission to correct an accepted meter reading.",
      );
    }
    if (result.kind === "reading-not-found") {
      return errorResponse(404, "NOT_FOUND", "The accepted meter reading was not found.");
    }
    if (result.kind === "duplicate-correction") {
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        "This correction request has already been processed.",
      );
    }
    if (result.kind === "invalid-reading-sequence") {
      const upperLimit = result.nextReading
        ? ` It cannot be greater than the following reading (${result.nextReading} m³).`
        : "";
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        `The corrected reading cannot be below the preceding reading (${result.previousReading} m³).${upperLimit}`,
      );
    }
    if (result.kind !== "success") {
      throw new Error("Meter reading correction returned an unexpected result.");
    }

    const emailSendingEnabled = isEmailOutboxSendingEnabled();
    if (result.emailQueued && emailSendingEnabled) {
      after(async () => {
        try {
          const delivery = await sendPendingOutboxEmails(
            "meter_reading_adjustment",
          );
          if (delivery.retried > 0 || delivery.failed > 0) {
            console.error(
              `[meter-readings.correct] Email delivery needs retry or failed (retried=${delivery.retried}, failed=${delivery.failed}).`,
            );
          }
        } catch (error) {
          logEmailDeliveryFailure(error);
        }
      });
    }

    const response = successResponse({
      reading: {
        id: result.readingId,
        previousReading: result.previousReading,
        currentReading: result.currentReading,
        consumption: result.consumption,
      },
      balanceAdjustment: result.balanceAdjustment,
      accountBalance: result.accountBalance,
      emailQueued: result.emailQueued,
      emailSendingEnabled,
    });
    setSessionCookie(response, sessionToken, result.sessionPolicy);
    return response;
  } catch (error) {
    const errorType = error instanceof Error ? error.name : "UnknownError";
    console.error(`[meter-readings.correct] Internal operation failed (${errorType}).`);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "The meter reading could not be corrected.",
    );
  }
}
