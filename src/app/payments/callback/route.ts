import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/auth/request";
import { parseStkPushCallback } from "@/lib/payments/stk-push-callback";
import {
  processStkPushCallback,
} from "@/lib/payments/stk-push";
import { readDarajaSandboxConfig } from "@/lib/payments/daraja";

function callbackResponse(status: number, description: string): NextResponse {
  return NextResponse.json(
    {
      ResultCode: status === 200 ? 0 : 1,
      ResultDesc: description,
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function logUnexpectedFailure(error: unknown): void {
  const errorType = error instanceof Error ? error.name : "UnknownError";
  console.error(`[payments.callback] Internal operation failed (${errorType}).`);
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    if (
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return callbackResponse(400, "Invalid callback.");
    }

    const body = await readJsonBody(request);
    const callback = body.ok ? parseStkPushCallback(body.value) : null;
    if (!callback) return callbackResponse(400, "Invalid callback.");

    const result = await processStkPushCallback(
      callback,
      readDarajaSandboxConfig({
        CONSUMER_KEY: process.env.CONSUMER_KEY,
        CONSUMER_SECRET: process.env.CONSUMER_SECRET,
        PASSKEY: process.env.PASSKEY,
        SHORT_CODE: process.env.SHORT_CODE,
        CALLBACK_URL: process.env.CALLBACK_URL,
      }),
    );
    if (result.kind === "retryable") {
      return callbackResponse(503, "Callback verification is temporarily unavailable.");
    }

    return callbackResponse(200, "Accepted.");
  } catch (error) {
    logUnexpectedFailure(error);
    return callbackResponse(503, "Callback processing is temporarily unavailable.");
  }
}
