import {
  centsToMoney,
  moneyToCents,
  signedCentsToMoney,
  signedMoneyToCents,
} from "@/lib/payments/state";

export function calculateBillingAmount(
  consumption: string,
  tariffRate: string,
): string | null {
  const consumptionMatch = /^(\d+)\.(\d{3})$/u.exec(consumption);
  const rateMatch = /^(\d+)\.(\d{2})$/u.exec(tariffRate);
  if (!consumptionMatch || !rateMatch) return null;

  const milliConsumption =
    BigInt(consumptionMatch[1]) * BigInt(1000) + BigInt(consumptionMatch[2]);
  const rateCents =
    BigInt(rateMatch[1]) * BigInt(100) + BigInt(rateMatch[2]);
  const numerator = milliConsumption * rateCents;
  const denominator = BigInt(1000);
  const wholeCents = numerator / denominator;
  const remainder = numerator % denominator;
  const roundedCents =
    remainder * BigInt(2) >= denominator
      ? wholeCents + BigInt(1)
      : wholeCents;

  const whole = roundedCents / BigInt(100);
  const cents = (roundedCents % BigInt(100)).toString().padStart(2, "0");
  return `${whole}.${cents}`;
}

export function formatUtcDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function addCalendarDays(value: Date, days: number): Date {
  const result = new Date(Date.UTC(
    value.getUTCFullYear(),
    value.getUTCMonth(),
    value.getUTCDate(),
  ));
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export type InvoiceDisplayStatus =
  | "UNPAID"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

export type InvoiceRegisterSortKey =
  | "invoice"
  | "customer"
  | "total"
  | "outstanding"
  | "due"
  | "status";

export type InvoiceRegisterSortDirection = "asc" | "desc";

type InvoiceRegisterSortable = {
  invoiceNumber: string;
  customerName: string;
  accountNumber: string;
  adjustedAmount: string;
  outstandingAmount: string;
  dueDate: string;
  status: InvoiceDisplayStatus;
};

export function sortInvoiceRegister<T extends InvoiceRegisterSortable>(
  invoices: readonly T[],
  sortKey: InvoiceRegisterSortKey,
  direction: InvoiceRegisterSortDirection,
): T[] {
  return [...invoices].sort((left, right) => {
    let comparison: number;

    switch (sortKey) {
      case "invoice":
        comparison = left.invoiceNumber.localeCompare(right.invoiceNumber);
        break;
      case "customer":
        comparison =
          left.customerName.localeCompare(right.customerName) ||
          left.accountNumber.localeCompare(right.accountNumber);
        break;
      case "total": {
        const leftAmount = signedMoneyToCents(left.adjustedAmount);
        const rightAmount = signedMoneyToCents(right.adjustedAmount);
        if (leftAmount === null || rightAmount === null) {
          throw new Error("An invoice total contains an invalid amount.");
        }
        comparison = leftAmount < rightAmount ? -1 : leftAmount > rightAmount ? 1 : 0;
        break;
      }
      case "outstanding": {
        const leftAmount = moneyToCents(left.outstandingAmount);
        const rightAmount = moneyToCents(right.outstandingAmount);
        if (leftAmount === null || rightAmount === null) {
          throw new Error("An invoice outstanding balance contains an invalid amount.");
        }
        comparison = leftAmount < rightAmount ? -1 : leftAmount > rightAmount ? 1 : 0;
        break;
      }
      case "due":
        comparison = left.dueDate.localeCompare(right.dueDate);
        break;
      case "status":
        comparison = left.status.localeCompare(right.status);
        break;
    }

    return direction === "asc" ? comparison : -comparison;
  });
}

export function filterInvoiceRegisterByStatus<
  T extends { status: InvoiceDisplayStatus },
>(invoices: readonly T[], status: InvoiceDisplayStatus): T[] {
  return invoices.filter((invoice) => invoice.status === status);
}

type InvoiceRegisterAmountsInput = {
  storedStatus: string;
  dueDate: string;
  todayInNairobi: string;
  totalAmount: string;
  correctionAdjustment: string;
  allocatedAmount: string;
  reversedAmount: string;
};

export type InvoiceRegisterAmounts = {
  adjustedAmount: string;
  correctionAdjustment: string;
  allocatedAmount: string;
  outstandingAmount: string;
  status: InvoiceDisplayStatus;
};

export type InvoiceRegisterSummary = {
  totalInvoiceCount: number;
  totalAmount: string;
  paidInvoiceCount: number;
  paidAmount: string;
  overdueInvoiceCount: number;
  overdueAmount: string;
  remainingInvoiceCount: number;
  remainingAmount: string;
};

export function calculateInvoiceRegisterAmounts(
  input: InvoiceRegisterAmountsInput,
): InvoiceRegisterAmounts {
  const allowedStatuses = new Set<string>([
    "UNPAID",
    "PARTIALLY_PAID",
    "PAID",
    "OVERDUE",
    "CANCELLED",
  ]);
  if (!allowedStatuses.has(input.storedStatus)) {
    throw new Error("An invoice has an unsupported stored status.");
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(input.dueDate) ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(input.todayInNairobi)
  ) {
    throw new Error("An invoice due date is not a valid calendar date.");
  }

  const total = moneyToCents(input.totalAmount);
  const correctionAdjustment = signedMoneyToCents(input.correctionAdjustment);
  const allocated = moneyToCents(input.allocatedAmount);
  const reversed = moneyToCents(input.reversedAmount);
  if (
    total === null ||
    correctionAdjustment === null ||
    allocated === null ||
    reversed === null
  ) {
    throw new Error("An invoice balance contains an invalid stored amount.");
  }

  const netAllocated = allocated - reversed;
  if (netAllocated < BigInt(0)) {
    throw new Error("Invoice allocation reversals exceed allocated payments.");
  }
  const adjustedTotal = total + correctionAdjustment;
  const outstanding = adjustedTotal - netAllocated;
  const outstandingAmount = outstanding > BigInt(0) ? outstanding : BigInt(0);

  let status: InvoiceDisplayStatus;
  if (input.storedStatus === "CANCELLED") {
    status = "CANCELLED";
  } else if (outstandingAmount === BigInt(0)) {
    status = "PAID";
  } else if (input.dueDate < input.todayInNairobi) {
    status = "OVERDUE";
  } else if (netAllocated > BigInt(0)) {
    status = "PARTIALLY_PAID";
  } else {
    status = "UNPAID";
  }

  return {
    adjustedAmount: signedCentsToMoney(adjustedTotal),
    correctionAdjustment: signedCentsToMoney(correctionAdjustment),
    allocatedAmount: signedCentsToMoney(netAllocated),
    outstandingAmount: centsToMoney(outstandingAmount),
    status,
  };
}

export function summarizeInvoiceRegisterAmounts(
  invoices: readonly InvoiceRegisterAmounts[],
): InvoiceRegisterSummary {
  let totalInvoiceCount = 0;
  let totalAmountCents = BigInt(0);
  let paidInvoiceCount = 0;
  let paidAmountCents = BigInt(0);
  let overdueInvoiceCount = 0;
  let overdueAmountCents = BigInt(0);
  let remainingInvoiceCount = 0;
  let remainingAmountCents = BigInt(0);

  for (const invoice of invoices) {
    if (invoice.status === "CANCELLED") continue;

    totalInvoiceCount += 1;
    const totalCents = signedMoneyToCents(invoice.adjustedAmount);
    const allocationsCents = moneyToCents(invoice.allocatedAmount);
    if (totalCents === null || allocationsCents === null) {
      throw new Error("An invoice register summary contains an invalid amount.");
    }
    totalAmountCents += totalCents;
    paidAmountCents += allocationsCents;

    if (invoice.status === "PAID") paidInvoiceCount += 1;
    const outstandingCents = moneyToCents(invoice.outstandingAmount);
    if (outstandingCents === null) {
      throw new Error("An invoice has an invalid outstanding amount.");
    }
    if (outstandingCents > BigInt(0)) {
      remainingInvoiceCount += 1;
      remainingAmountCents += outstandingCents;
    }
    if (invoice.status === "OVERDUE") {
      overdueInvoiceCount += 1;
      overdueAmountCents += outstandingCents;
    }
  }

  return {
    totalInvoiceCount,
    totalAmount: signedCentsToMoney(totalAmountCents),
    paidInvoiceCount,
    paidAmount: centsToMoney(paidAmountCents),
    overdueInvoiceCount,
    overdueAmount: centsToMoney(overdueAmountCents),
    remainingInvoiceCount,
    remainingAmount: centsToMoney(remainingAmountCents),
  };
}

export function getNairobiCalendarDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Africa/Nairobi",
  }).formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error("Could not format the current Africa/Nairobi calendar date.");
  }
  return `${year}-${month}-${day}`;
}
