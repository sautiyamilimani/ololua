import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateInvoiceBalance,
  getStoredInvoiceStatus,
  type InvoiceSettlement,
} from "./invoice-settlement";

const emptySettlement: InvoiceSettlement = {
  paymentAllocatedCents: BigInt(0),
  paymentReversedCents: BigInt(0),
  creditAllocationLedgerCents: BigInt(0),
  correctionAdjustmentCents: BigInt(0),
};

test("invoice balance includes credit allocations and reading corrections", () => {
  const balance = calculateInvoiceBalance("100.00", {
    ...emptySettlement,
    paymentAllocatedCents: BigInt(4_000),
    paymentReversedCents: BigInt(1_000),
    creditAllocationLedgerCents: BigInt(-2_000),
    correctionAdjustmentCents: BigInt(-500),
  });

  assert.deepEqual(balance, {
    effectiveTotalCents: BigInt(10_500),
    settledCents: BigInt(5_000),
    outstandingCents: BigInt(5_500),
  });
  assert.equal(
    getStoredInvoiceStatus(balance.outstandingCents, balance.settledCents),
    "PARTIALLY_PAID",
  );
});

test("an invoice is paid when applied credit exceeds its corrected amount", () => {
  const balance = calculateInvoiceBalance("100.00", {
    ...emptySettlement,
    creditAllocationLedgerCents: BigInt(-12_000),
  });

  assert.equal(balance.outstandingCents, BigInt(-2_000));
  assert.equal(
    getStoredInvoiceStatus(balance.outstandingCents, balance.settledCents),
    "PAID",
  );
});
