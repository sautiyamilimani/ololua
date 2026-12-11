import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/auth/request";
import { parseStkPushCallback } from "@/lib/payments/stk-push-callback";
import {
  processStkPushCallback,
} from "@/lib/payments/stk-push";
import {
  getDarajaCallbackSourceIp,
  parseDarajaCallbackAllowedIps,
} from "@/lib/payments/daraja-callback-ip";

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
    const allowedIps = parseDarajaCallbackAllowedIps(
      process.env.DARAJA_CALLBACK_ALLOWED_IPS,
    );
    if (!allowedIps) {
      console.error("[payments.callback] Callback IP allowlist is missing or invalid.");
      return callbackResponse(503, "Callback security configuration is unavailable.");
    }

    const sourceIp = getDarajaCallbackSourceIp(request);
    if (!sourceIp || !allowedIps.has(sourceIp)) {
      return callbackResponse(403, "Callback source is not allowed.");
    }

    if (
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return callbackResponse(400, "Invalid callback.");
    }

    const body = await readJsonBody(request);
    const callback = body.ok ? parseStkPushCallback(body.value) : null;
    if (!callback) return callbackResponse(400, "Invalid callback.");

    const result = await processStkPushCallback(callback);
    if (result.kind === "retryable") {
      return callbackResponse(503, "The callback is missing required payment details.");
    }

    return callbackResponse(200, "Accepted.");
  } catch (error) {
    logUnexpectedFailure(error);
    return callbackResponse(503, "Callback processing is temporarily unavailable.");
  }
}
