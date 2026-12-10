export type StkPushInput = {
  amount: string;
  phoneNumber: string;
};

const MAX_STK_AMOUNT_KES = BigInt(150_000);

export function normalizeKenyanMobileNumber(value: string): string | null {
  const compact = value.trim().replace(/[\s()-]/gu, "");
  const match = /^(?:\+?254|0)([17]\d{8})$/u.exec(compact);
  return match ? `254${match[1]}` : null;
}

export function parseStkPushInput(value: unknown): StkPushInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).some(
      (key) => key !== "amount" && key !== "phoneNumber",
    ) ||
    typeof record.amount !== "string" ||
    typeof record.phoneNumber !== "string"
  ) {
    return null;
  }

  const amountText = record.amount.trim();
  if (!/^\d+$/u.test(amountText)) return null;

  const amount = BigInt(amountText);
  if (amount < BigInt(1) || amount > MAX_STK_AMOUNT_KES) return null;

  const phoneNumber = normalizeKenyanMobileNumber(record.phoneNumber);
  if (!phoneNumber) return null;

  return { amount: amount.toString(), phoneNumber };
}
