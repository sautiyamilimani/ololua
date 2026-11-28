import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getApplicationOrigin, hasValidCsrfHeaders } from "@/lib/auth/csrf";
import {
  METER_READ_PERMISSION,
  READINGS_SUBMIT_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import { readJsonBody } from "@/lib/auth/request";
import { errorResponse, successResponse } from "@/lib/auth/response";
import { getActiveSession } from "@/lib/auth/session";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "@/lib/auth/session-token";
import { parseSubmitMeterReadingInput } from "@/lib/meter-readings/input";
import { submitMeterReading } from "@/lib/meter-readings/management";
import {
  listMeterReadings,
  listSubmittableAssignments,
} from "@/lib/meter-readings/query";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/** List recent meter readings and active assignable meters for authorized staff. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    const session = await getActiveSession(sessionToken);
    if (!session) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (session.user.accountType !== "staff") {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You are not allowed to view meter readings.",
      );
    }

    const [canSubmit, canReadMeters] = await Promise.all([
      userHasPermission(session.user.id, READINGS_SUBMIT_PERMISSION),
      userHasPermission(session.user.id, METER_READ_PERMISSION),
    ]);
    if (!canSubmit && !canReadMeters) {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You are not allowed to view meter readings.",
      );
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("q")?.trim().slice(0, 100) ?? "";
    const assignmentIdParam = searchParams.get("assignmentId")?.trim() ?? "";
    if (assignmentIdParam && !UUID_PATTERN.test(assignmentIdParam)) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The assignment filter must be a valid ID.",
      );
    }
    const unusualParam = searchParams.get("unusualOnly")?.trim().toLowerCase();
    const unusualOnly = unusualParam === "1" || unusualParam === "true";

    const limitParam = searchParams.get("limit");
    let limit = 50;
    if (limitParam !== null && limitParam.trim() !== "") {
      const parsed = Number(limitParam);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        return errorResponse(
          400,
          "VALIDATION_ERROR",
          "The limit query parameter must be a whole number between 1 and 100.",
        );
      }
      limit = parsed;
    }

    const [readings, activeAssignments] = await Promise.all([
      listMeterReadings({
        search,
        assignmentId: assignmentIdParam || undefined,
        unusualOnly,
        limit,
      }),
      canSubmit ? listSubmittableAssignments() : Promise.resolve([]),
    ]);

    return successResponse({
      readings,
      activeAssignments,
    });
  } catch (error) {
    const errorType = error instanceof Error ? error.name : "UnknownError";
    console.error(`[meter-readings.list] Internal operation failed (${errorType}).`);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Meter readings could not be loaded.",
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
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
        "The meter reading request is invalid.",
      );
    }

    const body = await readJsonBody(request);
    const input = body.ok ? parseSubmitMeterReadingInput(body.value) : null;
    if (!input) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "Provide a valid meter assignment, reading value, and idempotency key.",
      );
    }

    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }

    const result = await submitMeterReading(sessionToken, input);
    if (result.kind === "unauthenticated") {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (result.kind === "forbidden") {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You are not allowed to submit meter readings.",
      );
    }
    if (result.kind === "assignment-not-found") {
      return errorResponse(
        404,
        "NOT_FOUND",
        "The selected meter assignment was not found.",
      );
    }
    if (result.kind === "assignment-inactive") {
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        "This meter assignment has already been removed.",
      );
    }
    if (result.kind === "meter-not-active") {
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        "Readings cannot be submitted for a defective meter.",
      );
    }
    if (result.kind === "account-not-active") {
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        "Readings can only be submitted for active service accounts.",
      );
    }
    if (result.kind === "duplicate-reading") {
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        "A reading for this meter at that timestamp or submission key already exists.",
      );
    }
    if (result.kind === "current-reading-too-low") {
      return errorResponse(
        409,
        "METER_READING_CONFLICT",
        `Current reading cannot be lower than the previous baseline (${result.previousReading} m³).`,
      );
    }
    if (result.kind === "tariff-not-found") {
      return errorResponse(
        409,
        "TARIFF_NOT_FOUND",
        "No active tariff covers this service variant on the reading date.",
      );
    }
    if (result.kind === "due-days-setting-invalid") {
      return errorResponse(
        409,
        "BILLING_CONFIGURATION_ERROR",
        "Invoice due-days configuration is missing or invalid.",
      );
    }
    if (result.kind !== "success") {
      throw new Error("Meter reading submission returned an unexpected result.");
    }

    const response = successResponse(
      {
        reading: {
          id: result.readingId,
          previousReading: result.previousReading,
          currentReading: result.currentReading,
          consumption: result.consumption,
          unusualConsumptionFlag: result.unusualConsumptionFlag,
          invoice: {
            id: result.invoiceId,
            invoiceNumber: result.invoiceNumber,
            tariffRate: result.tariffRate,
            totalAmount: result.totalAmount,
            dueDate: result.dueDate,
          },
        },
      },
      201,
    );
    setSessionCookie(response, sessionToken, result.sessionPolicy);
    return response;
  } catch (error) {
    const errorType = error instanceof Error ? error.name : "UnknownError";
    console.error(`[meter-readings.submit] Internal operation failed (${errorType}).`);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "The meter reading could not be submitted.",
    );
  }
}
