import { NextResponse } from "next/server";
import { markReceiptVerificationTimeout } from "@/lib/payments/receipt-verification";
import {
  getDarajaCallbackSourceIp,
  parseDarajaCallbackAllowedIps,
} from "@/lib/payments/daraja-callback-ip";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const allowedIps = parseDarajaCallbackAllowedIps(
      process.env.DARAJA_CALLBACK_ALLOWED_IPS,
    );
    if (!allowedIps) {
      console.error("[payments.transaction-status.timeout] Callback IP allowlist is missing or invalid.");
      return NextResponse.json(
        { ResultCode: 1, ResultDesc: "Callback security configuration is unavailable." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const sourceIp = getDarajaCallbackSourceIp(request);
    if (!sourceIp || !allowedIps.has(sourceIp)) {
      return NextResponse.json(
        { ResultCode: 1, ResultDesc: "Callback source is not allowed." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const url = new URL(request.url);
    const checkId = url.searchParams.get("checkId");
    const token = url.searchParams.get("token");
    if (!checkId || !token) {
      return NextResponse.json(
        { ResultCode: 1, ResultDesc: "Invalid request." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const accepted = await markReceiptVerificationTimeout(checkId, token);
    return NextResponse.json(
      {
        ResultCode: accepted ? 0 : 1,
        ResultDesc: accepted ? "Accepted." : "Invalid request.",
      },
      {
        status: accepted ? 200 : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return NextResponse.json(
      { ResultCode: 1, ResultDesc: "Request could not be processed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
