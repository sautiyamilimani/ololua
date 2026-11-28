import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addCalendarDays,
  calculateBillingAmount,
  calculateInvoiceRegisterAmounts,
  filterInvoiceRegisterByStatus,
  formatUtcDate,
  getNairobiCalendarDate,
  sortInvoiceRegister,
  summarizeInvoiceRegisterAmounts,
} from "./state";

test("invoice status filtering returns only invoices with the selected status", () => {
  const invoices = [
    { invoiceNumber: "unpaid", status: "UNPAID" },
    { invoiceNumber: "partial", status: "PARTIALLY_PAID" },
    { invoiceNumber: "paid", status: "PAID" },
    { invoiceNumber: "overdue", status: "OVERDUE" },
    { invoiceNumber: "cancelled", status: "CANCELLED" },
  ] as const;

  assert.deepEqual(
    filterInvoiceRegisterByStatus(invoices, "OVERDUE").map(
      (invoice) => invoice.invoiceNumber,
    ),
    ["overdue"],
  );
});

test("invoice register sorting uses exact money values without mutating results", () => {
  const invoices = [
    {
      invoiceNumber: "INV-03",
      customerName: "B",
      accountNumber: "ACC-3",
      adjustedAmount: "100000000000.10",
      outstandingAmount: "100.00",
      dueDate: "2026-12-10",
      status: "UNPAID",
    },
    {
      invoiceNumber: "INV-01",
      customerName: "A",
      accountNumber: "ACC-1",
      adjustedAmount: "9.99",
      outstandingAmount: "10.00",
      dueDate: "2026-12-01",
      status: "PAID",
    },
  ] as const;

  assert.deepEqual(
    sortInvoiceRegister(invoices, "total", "asc").map(
      (invoice) => invoice.invoiceNumber,
    ),
    ["INV-01", "INV-03"],
  );
  assert.deepEqual(invoices.map((invoice) => invoice.invoiceNumber), [
    "INV-03",
    "INV-01",
  ]);
  assert.deepEqual(
    sortInvoiceRegister(invoices, "due", "desc").map(
      (invoice) => invoice.invoiceNumber,
    ),
    ["INV-03", "INV-01"],
  );
});

test("billing amount uses exact consumption and tariff-rate arithmetic", () => {
  assert.equal(calculateBillingAmount("12.500", "50.00"), "625.00");
  assert.equal(calculateBillingAmount("0.000", "50.00"), "0.00");
  assert.equal(calculateBillingAmount("1.001", "0.50"), "0.50");
});

test("invoice due date adds UTC calendar days", () => {
  const issuedAt = new Date("2026-11-22T23:30:00.000Z");
  assert.equal(formatUtcDate(addCalendarDays(issuedAt, 30)), "2026-12-22");
});

test("invoice status uses outstanding balance and the Nairobi due-date boundary", () => {
  const invoice = {
    storedStatus: "UNPAID",
    dueDate: "2026-11-27",
    todayInNairobi: "2026-11-28",
    totalAmount: "100.00",
    correctionAdjustment: "0.00",
    allocatedAmount: "25.00",
    reversedAmount: "0.00",
  };

  assert.deepEqual(calculateInvoiceRegisterAmounts(invoice), {
    adjustedAmount: "100.00",
    correctionAdjustment: "0.00",
    allocatedAmount: "25.00",
    outstandingAmount: "75.00",
    status: "OVERDUE",
  });
  assert.equal(
    calculateInvoiceRegisterAmounts({
      ...invoice,
      dueDate: "2026-11-28",
    }).status,
    "PARTIALLY_PAID",
  );
});

test("invoice correction adjustments and reversed allocations affect the balance", () => {
  const base = {
    storedStatus: "PARTIALLY_PAID",
    dueDate: "2026-12-12",
    todayInNairobi: "2026-11-28",
    totalAmount: "100.00",
    allocatedAmount: "80.00",
    reversedAmount: "20.00",
  };

  assert.deepEqual(
    calculateInvoiceRegisterAmounts({
      ...base,
      correctionAdjustment: "-10.00",
    }),
    {
      adjustedAmount: "90.00",
      correctionAdjustment: "-10.00",
      allocatedAmount: "60.00",
      outstandingAmount: "30.00",
      status: "PARTIALLY_PAID",
    },
  );
  assert.equal(
    calculateInvoiceRegisterAmounts({
      ...base,
      storedStatus: "CANCELLED",
      correctionAdjustment: "0.00",
    }).status,
    "CANCELLED",
  );
});

test("invoice summary excludes cancelled invoices and accounts for remaining balances", () => {
  const summary = summarizeInvoiceRegisterAmounts([
    {
      adjustedAmount: "100.00",
      correctionAdjustment: "0.00",
      allocatedAmount: "100.00",
      outstandingAmount: "0.00",
      status: "PAID",
    },
    {
      adjustedAmount: "200.00",
      correctionAdjustment: "0.00",
      allocatedAmount: "50.00",
      outstandingAmount: "150.00",
      status: "PARTIALLY_PAID",
    },
    {
      adjustedAmount: "50.00",
      correctionAdjustment: "0.00",
      allocatedAmount: "10.00",
      outstandingAmount: "40.00",
      status: "OVERDUE",
    },
    {
      adjustedAmount: "900.00",
      correctionAdjustment: "0.00",
      allocatedAmount: "900.00",
      outstandingAmount: "0.00",
      status: "CANCELLED",
    },
  ]);

  assert.deepEqual(summary, {
    totalInvoiceCount: 3,
    totalAmount: "350.00",
    paidInvoiceCount: 1,
    paidAmount: "160.00",
    overdueInvoiceCount: 1,
    overdueAmount: "40.00",
    remainingInvoiceCount: 2,
    remainingAmount: "190.00",
  });
});

test("Nairobi calendar date formatting handles UTC date rollover", () => {
  assert.equal(
    getNairobiCalendarDate(new Date("2026-11-28T21:30:00.000Z")),
    "2026-11-29",
  );
});
