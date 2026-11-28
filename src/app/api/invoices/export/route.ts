import { cookies } from "next/headers";
import { connection } from "next/server";
import { errorResponse } from "@/lib/auth/response";
import { getActiveSession } from "@/lib/auth/session";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import { listInvoiceRegister } from "@/lib/meter-billings/query";
import { createInvoiceRegisterPdf } from "@/lib/meter-billings/pdf";
import {
  getNairobiCalendarDate,
  type InvoiceRegisterSortDirection,
  type InvoiceRegisterSortKey,
  type InvoiceDisplayStatus,
} from "@/lib/meter-billings/state";

const MAX_SEARCH_LENGTH = 100;

function logUnexpectedExportFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[invoice-export] Internal operation failed (${errorType}).`);
}

function isInvoiceRegisterSortKey(
  value: string | undefined,
): value is InvoiceRegisterSortKey {
  return (
    value === "invoice" ||
    value === "customer" ||
    value === "total" ||
    value === "outstanding" ||
    value === "due" ||
    value === "status"
  );
}

export async function GET(request: Request): Promise<Response> {
  await connection();

  try {
    const searchParams = new URL(request.url).searchParams;
    const queryValues = searchParams.getAll("q");
    const statusValues = searchParams.getAll("status");
    const sortValues = searchParams.getAll("sort");
    const directionValues = searchParams.getAll("direction");
    const statusValue = statusValues[0];
    const sortValue = sortValues[0];
    const directionValue = directionValues[0];
    const isValidStatus =
      statusValue === "UNPAID" ||
      statusValue === "PARTIALLY_PAID" ||
      statusValue === "PAID" ||
      statusValue === "OVERDUE" ||
      statusValue === "CANCELLED";
    const isValidSort = isInvoiceRegisterSortKey(sortValue);
    const isValidDirection =
      directionValue === "asc" || directionValue === "desc";
    if (
      queryValues.length > 1 ||
      statusValues.length > 1 ||
      sortValues.length > 1 ||
      directionValues.length > 1 ||
      (statusValue !== undefined && !isValidStatus) ||
      (sortValue !== undefined && !isValidSort) ||
      (directionValue !== undefined && !isValidDirection) ||
      (directionValue !== undefined && sortValue === undefined) ||
      (queryValues[0] !== undefined &&
        queryValues[0].trim().length > MAX_SEARCH_LENGTH)
    ) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "The invoice export filters are invalid.",
      );
    }
    const searchTerm = queryValues[0]?.trim() ?? "";
    const status: InvoiceDisplayStatus | undefined = isValidStatus
      ? statusValue
      : undefined;
    const sort: InvoiceRegisterSortKey | undefined = isValidSort
      ? sortValue
      : undefined;
    const direction: InvoiceRegisterSortDirection | undefined =
      isValidDirection ? directionValue : undefined;

    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (!isValidSessionToken(sessionToken)) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }

    const session = await getActiveSession(sessionToken);
    if (!session) {
      return errorResponse(401, "UNAUTHENTICATED", "Sign in to continue.");
    }
    if (
      session.user.accountType !== "staff" ||
      !session.canManageStaffAccounts
    ) {
      return errorResponse(
        403,
        "FORBIDDEN",
        "You are not allowed to export the invoice register.",
      );
    }

    const invoices = await listInvoiceRegister({
      search: searchTerm,
      status,
      sort,
      direction,
    });
    const generatedAt = new Date();
    const pdf = await createInvoiceRegisterPdf(invoices, {
      searchTerm,
      generatedAt,
    });
    const filename = `ololua-invoice-register-${getNairobiCalendarDate(generatedAt)}.pdf`;

    return new Response(new Uint8Array(pdf), {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(pdf.byteLength),
        "Content-Type": "application/pdf",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logUnexpectedExportFailure(error);
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "The invoice register could not be exported.",
    );
  }
}
