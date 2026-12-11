import { isRecord } from "@/lib/auth/request";
import { classifyStkPushFailure, type StkPushFailureReason } from "./stk-push-failure";

export type StkPushCallback = {
  checkoutRequestId: string;
  merchantRequestId: string;
  resultCode: number;
  receiptNumber: string | null;
};

export type StkPushCallbackSettlementResult =
  | { kind: "completed" }
  | {
      kind: "failed";
      resultCode: number;
      failureReason: StkPushFailureReason;
    }
  | { kind: "retryable" };

export function getStkPushCallbackSettlementResult(
  callback: Pick<StkPushCallback, "resultCode" | "receiptNumber">,
): StkPushCallbackSettlementResult {
  if (callback.resultCode === 0) {
    return callback.receiptNumber
      ? { kind: "completed" }
      : { kind: "retryable" };
  }

  return {
    kind: "failed",
    resultCode: callback.resultCode,
    failureReason: classifyStkPushFailure(callback.resultCode),
  };
}

function parseResultCode(value: unknown): number | null {
  const resultCode =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/u.test(value)
        ? Number(value)
        : Number.NaN;
  return Number.isSafeInteger(resultCode) && resultCode >= 0
    ? resultCode
    : null;
}

function parseRequestId(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 100 ||
    value.trim() !== value
  ) {
    return null;
  }
  return value;
}

function parseReceiptNumber(metadata: unknown): string | null | undefined {
  if (metadata === undefined || metadata === null) return null;
  if (!isRecord(metadata) || !Array.isArray(metadata.Item)) return undefined;
  if (metadata.Item.length > 32) return undefined;

  let receiptNumber: string | null = null;
  for (const item of metadata.Item) {
    if (
      !isRecord(item) ||
      typeof item.Name !== "string" ||
      item.Name.length === 0 ||
      item.Name.length > 64
    ) {
      return undefined;
    }
    if (item.Name !== "MpesaReceiptNumber") continue;
    if (
      receiptNumber !== null ||
      typeof item.Value !== "string" ||
      item.Value.trim().length === 0 ||
      item.Value.length > 100
    ) {
      return undefined;
    }
    receiptNumber = item.Value.trim();
  }
  return receiptNumber;
}

export function parseStkPushCallback(value: unknown): StkPushCallback | null {
  if (!isRecord(value) || !isRecord(value.Body)) return null;
  const callback = value.Body.stkCallback;
  if (!isRecord(callback)) return null;

  const checkoutRequestId = parseRequestId(callback.CheckoutRequestID);
  const merchantRequestId = parseRequestId(callback.MerchantRequestID);
  const resultCode = parseResultCode(callback.ResultCode);
  const resultDescription = callback.ResultDesc;
  const receiptNumber = parseReceiptNumber(callback.CallbackMetadata);
  if (
    checkoutRequestId === null ||
    merchantRequestId === null ||
    resultCode === null ||
    typeof resultDescription !== "string" ||
    resultDescription.length > 512 ||
    receiptNumber === undefined
  ) {
    return null;
  }

  return {
    checkoutRequestId,
    merchantRequestId,
    resultCode,
    receiptNumber,
  };
}
