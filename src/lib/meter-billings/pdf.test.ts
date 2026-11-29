import assert from "node:assert/strict";
import { test } from "node:test";
import type { InvoiceRegisterItem } from "./query";
import { createInvoiceRegisterPdf } from "./pdf";

const invoice: InvoiceRegisterItem = {
  id: "invoice-1",
  invoiceNumber: "OLO-INV-000065",
  customerName: "Example Customer",
  customerNumber: "OLO-000201",
  accountNumber: "OLO-000055",
  meterSerialNumber: "MTR_005",
  meterLocation: null,
  billingPeriodStart: "2026-11-27",
  billingPeriodEnd: "2026-11-28",
  previousReading: "0.000",
  currentReading: "30.000",
  consumption: "30.000",
  issuedAt: "2026-11-28T10:00:00.000Z",
  dueDate: "2026-12-12",
  originalAmount: "1500.00",
  adjustedAmount: "1500.00",
  correctionAdjustment: "0.00",
  allocatedAmount: "0.00",
  outstandingAmount: "1500.00",
  status: "UNPAID",
};

test("invoice register PDF is a complete downloadable PDF document", async () => {
  const pdf = await createInvoiceRegisterPdf([invoice], {
    searchTerm: "OLO-INV-000065",
    generatedAt: new Date("2026-11-28T12:00:00.000Z"),
  });
  const content = pdf.toString("latin1");

  assert.match(content, /^%PDF-/u);
  assert.ok(pdf.byteLength > 500);
  assert.ok(content.trimEnd().endsWith("%%EOF"));
});

test("invoice register PDF can represent an empty search result", async () => {
  const pdf = await createInvoiceRegisterPdf([], {
    searchTerm: "no matching invoice",
    generatedAt: new Date("2026-11-28T12:00:00.000Z"),
  });

  assert.match(pdf.toString("latin1"), /^%PDF-/u);
  assert.ok(pdf.byteLength > 500);
});
