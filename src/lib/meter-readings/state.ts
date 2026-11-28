export function getReadingConsumption(
  previousReading: string,
  currentReading: string,
): string | null {
  function toMilliUnits(value: string): bigint | null {
    const match = /^(\d+)\.(\d{3})$/u.exec(value);
    if (!match) return null;
    return BigInt(match[1]) * BigInt(1000) + BigInt(match[2]);
  }
  function fromMilliUnits(value: bigint): string {
    const whole = value / BigInt(1000);
    const fraction = (value % BigInt(1000)).toString().padStart(3, "0");
    return `${whole}.${fraction}`;
  }

  const previous = toMilliUnits(previousReading);
  const current = toMilliUnits(currentReading);
  if (previous === null || current === null || current < previous) return null;
  return fromMilliUnits(current - previous);
}

export type NairobiMonthWindow = {
  start: Date;
  end: Date;
};

function getNairobiDateParts(value: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "numeric",
  }).formatToParts(value);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(byType.get("year")),
    month: Number(byType.get("month")),
  };
}

function getNairobiMonthStartUtc(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1, -3));
}

export function getNairobiMonthWindow(value: Date): NairobiMonthWindow {
  const { year, month } = getNairobiDateParts(value);
  return {
    start: getNairobiMonthStartUtc(year, month),
    end: getNairobiMonthStartUtc(year, month + 1),
  };
}

export function isWithinNairobiMonth(value: Date, window: NairobiMonthWindow): boolean {
  return value >= window.start && value < window.end;
}
