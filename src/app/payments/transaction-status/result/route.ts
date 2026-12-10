import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/auth/request";
import { readDarajaSandboxConfig } from "@/lib/payments/daraja";
import { queryDarajaStkPush } from "@/lib/payments/daraja";
import { processReceiptVerificationCallback } from "@/lib/payments/receipt-verification";

function response(status: number): NextResponse {
  return NextResponse.json(
    {
      ResultCode: status === 200 ? 0 : 1,
      ResultDesc:
        status === 200
          ? "Accepted."
          : "Receipt verification is temporarily unavailable.",
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[payments.transaction-status.result] Processing failed (${errorType}).`);
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    if (
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return response(400);
    }
    const url = new URL(request.url);
    const checkId = url.searchParams.get("checkId");
    const token = url.searchParams.get("token");
    if (!checkId || !token) return response(400);

    const body = await readJsonBody(request);
    if (!body.ok) return response(400);
    const result = await processReceiptVerificationCallback(
      checkId,
      token,
      body.value,
      readDarajaSandboxConfig({
        CONSUMER_KEY: process.env.CONSUMER_KEY,
        CONSUMER_SECRET: process.env.CONSUMER_SECRET,
        PASSKEY: process.env.PASSKEY,
        SHORT_CODE: process.env.SHORT_CODE,
        CALLBACK_URL: process.env.CALLBACK_URL,
      }),
      queryDarajaStkPush,
    );
    if (result.kind === "retryable") return response(503);
    return response(200);
  } catch (error) {
    logUnexpectedFailure(error);
    return response(503);
  }
}
