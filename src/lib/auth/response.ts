import { NextResponse } from "next/server";

type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "CURRENT_PASSWORD_INVALID"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "ACCOUNT_SUSPENDED"
  | "INVITATION_INVALID"
  | "INVITATION_CONFLICT"
  | "ACCOUNT_STATUS_CONFLICT"
  | "STAFF_ROLE_CHANGE_CONFLICT"
  | "LAST_ACTIVE_ADMIN"
  | "RESET_TOKEN_INVALID"
  | "OTP_INVALID"
  | "EMAIL_DELIVERY_UNAVAILABLE"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "CUSTOMER_CONFLICT"
  | "CUSTOMER_EMAIL_REQUIRED"
  | "CUSTOMER_EMAIL_CHANGE_RESTRICTED"
  | "STAFF_CUSTOMER_ACCESS_CONFLICT"
  | "METER_CONFLICT"
  | "METER_ASSIGNMENT_CONFLICT"
  | "METER_READING_CONFLICT"
  | "TARIFF_NOT_FOUND"
  | "BILLING_CONFIGURATION_ERROR"
  | "CUSTOMER_METER_ACCOUNT_CONFLICT"
  | "DOMESTIC_ACCOUNT_EXISTS"
  | "INVOICE_NOT_FOUND"
  | "INVOICE_NOT_PAYABLE"
  | "INVOICE_REFERENCE_UNSUPPORTED"
  | "PAYMENT_REFERENCE_CONFLICT"
  | "PAYMENT_REQUEST_PENDING"
  | "PAYMENT_NOT_QUERYABLE"
  | "PAYMENT_PROVIDER_REJECTED"
  | "PAYMENT_PROVIDER_UNAVAILABLE"
  | "RECEIPT_ALREADY_USED"
  | "RECEIPT_CHECK_LIMIT"
  | "IDEMPOTENCY_KEY_REUSED"
  | "CSRF_FAILED"
  | "INTERNAL_ERROR";

export function successResponse<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(
    { success: true, data },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
): NextResponse {
  return NextResponse.json(
    { success: false, error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
