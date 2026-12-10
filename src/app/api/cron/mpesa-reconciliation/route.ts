import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { readDarajaSandboxConfig } from "@/lib/payments/daraja";
import { reconcilePendingStkPushes } from "@/lib/payments/stk-push";

export const runtime = "nodejs";
export const maxDuration = 60;

function hasValidCronAuthorization(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || !authorization?.startsWith("Bearer ")) return false;

  const supplied = Buffer.from(authorization.slice("Bearer ".length));
  const expected = Buffer.from(secret);
  return (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  );
}

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[mpesa.reconciliation] Internal operation failed (${errorType}).`);
}

export async function GET(request: Request): Promise<NextResponse> {
  if (!hasValidCronAuthorization(request)) {
    return NextResponse.json(
      { success: false, error: "Unauthorized." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const config = readDarajaSandboxConfig({
    CONSUMER_KEY: process.env.CONSUMER_KEY,
    CONSUMER_SECRET: process.env.CONSUMER_SECRET,
    PASSKEY: process.env.PASSKEY,
    SHORT_CODE: process.env.SHORT_CODE,
    CALLBACK_URL: process.env.CALLBACK_URL,
  });
  if (!config) {
    return NextResponse.json(
      { success: false, error: "M-Pesa sandbox configuration is unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const result = await reconcilePendingStkPushes(config);
    return NextResponse.json(
      { success: true, data: result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logUnexpectedFailure(error);
    return NextResponse.json(
      { success: false, error: "M-Pesa reconciliation could not complete." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
