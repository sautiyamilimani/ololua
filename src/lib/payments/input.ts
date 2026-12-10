export type RecordPaymentInput = {
  amount: string;
  paymentMethod: "cash" | "mpesa" | "bank" | "other";
  externalReference: string | null;
  payerPhone: string | null;
  notes: string | null;
};

function isPaymentMethod(
  value: unknown,
): value is RecordPaymentInput["paymentMethod"] {
  return value === "cash" || value === "mpesa" || value === "bank" || value === "other";
}

function parseMoney(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/u.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  if (whole.length > 10) return null;
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

function parseOptionalString(
  record: Record<string, unknown>,
  key: string,
  maxLength?: number,
): { valid: true; value: string | null } | { valid: false } {
  const value = record[key];
  if (value === undefined || value === null) {
    return { valid: true, value: null };
  }
  if (typeof value !== "string") return { valid: false };
  const normalized = value.trim() || null;
  if (normalized !== null && maxLength !== undefined && normalized.length > maxLength) {
    return { valid: false };
  }
  return { valid: true, value: normalized };
}

export function parseRecordPaymentInput(value: unknown): RecordPaymentInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const allowed = new Set([
    "amount",
    "paymentMethod",
    "externalReference",
    "payerPhone",
    "notes",
  ]);
  if (Object.keys(record).some((key) => !allowed.has(key))) return null;
  const amount = parseMoney(record.amount);
  if (amount === null || amount === "0.00") return null;
  if (!isPaymentMethod(record.paymentMethod)) return null;

  const externalReference = parseOptionalString(record, "externalReference", 100);
  const payerPhone = parseOptionalString(record, "payerPhone", 20);
  const notes = parseOptionalString(record, "notes");
  if (!externalReference.valid || !payerPhone.valid || !notes.valid) return null;

  return {
    amount,
    paymentMethod: record.paymentMethod,
    externalReference: externalReference.value,
    payerPhone: payerPhone.value,
    notes: notes.value,
  };
}
