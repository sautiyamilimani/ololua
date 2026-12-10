import { NextResponse } from "next/server";
import { markReceiptVerificationTimeout } from "@/lib/payments/receipt-verification";

export async function POST(request: Request): Promise<NextResponse> {
  try {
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
