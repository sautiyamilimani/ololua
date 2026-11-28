export type SubmitMeterReadingInput = {
  meterAssignmentId: string;
  currentReading: string;
  idempotencyKey: string;
  notes: string | null;
};

export type CorrectMeterReadingInput = {
  currentReading: string;
  reason: string;
  idempotencyKey: string;
};

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function parseReadingValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,3})?$/u.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  if (whole.length > 9) return null;
  return `${whole}.${fraction.padEnd(3, "0")}`;
}

export function parseSubmitMeterReadingInput(value: unknown): SubmitMeterReadingInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const allowed = new Set([
    "meterAssignmentId",
    "currentReading",
    "idempotencyKey",
    "notes",
  ]);
  if (Object.keys(record).some((key) => !allowed.has(key))) return null;
  if (!isUuid(record.meterAssignmentId)) return null;
  const currentReading = parseReadingValue(record.currentReading);
  if (currentReading === null) return null;
  if (
    typeof record.idempotencyKey !== "string" ||
    record.idempotencyKey.trim().length === 0 ||
    record.idempotencyKey.trim().length > 100
  ) return null;
  if (
    record.notes !== undefined &&
    record.notes !== null &&
    typeof record.notes !== "string"
  ) return null;

  return {
    meterAssignmentId: record.meterAssignmentId,
    currentReading,
    idempotencyKey: record.idempotencyKey.trim(),
    notes:
      typeof record.notes === "string"
        ? record.notes.trim() || null
        : null,
  };
}

export function parseCorrectMeterReadingInput(value: unknown): CorrectMeterReadingInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const allowed = new Set(["currentReading", "reason", "idempotencyKey"]);
  if (Object.keys(record).some((key) => !allowed.has(key))) return null;

  const currentReading = parseReadingValue(record.currentReading);
  if (
    currentReading === null ||
    typeof record.reason !== "string" ||
    record.reason.trim().length === 0 ||
    record.reason.trim().length > 500 ||
    typeof record.idempotencyKey !== "string" ||
    record.idempotencyKey.trim().length === 0 ||
    record.idempotencyKey.trim().length > 80
  ) return null;

  return {
    currentReading,
    reason: record.reason.trim(),
    idempotencyKey: record.idempotencyKey.trim(),
  };
}
