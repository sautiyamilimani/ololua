export type StkPushFailureReason =
  | "USER_CANCELLED"
  | "INSUFFICIENT_FUNDS"
  | "FAILED";

export function classifyStkPushFailure(
  resultCode: number,
): StkPushFailureReason {
  if (resultCode === 1032) return "USER_CANCELLED";
  if (resultCode === 1) return "INSUFFICIENT_FUNDS";
  return "FAILED";
}

export function getStkPushFailureMessage(
  reason: StkPushFailureReason,
): string {
  switch (reason) {
    case "USER_CANCELLED":
      return "Cancelled by user. The customer cancelled the M-Pesa prompt. Resend only if they ask.";
    case "INSUFFICIENT_FUNDS":
      return "Not enough M-Pesa balance. Ask the customer to top up, then resend the prompt.";
    case "FAILED":
      return "The M-Pesa prompt failed. Confirm the customer's phone and try again.";
  }
}
