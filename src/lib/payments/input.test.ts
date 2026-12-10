import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRecordPaymentInput } from "./input";

test("payment input normalizes the invoice payment request body", () => {
  assert.deepEqual(
    parseRecordPaymentInput({
      amount: "625.5",
      paymentMethod: "mpesa",
      externalReference: " MPESA123 ",
      payerPhone: null,
      notes: "  Counter payment ",
    }),
    {
      amount: "625.50",
      paymentMethod: "mpesa",
      externalReference: "MPESA123",
      payerPhone: null,
      notes: "Counter payment",
    },
  );
});

test("payment input rejects invalid values and server-controlled fields", () => {
  const valid = {
    amount: "10.00",
    paymentMethod: "cash",
  };
  assert.equal(parseRecordPaymentInput({ ...valid, amount: "0.00" }), null);
  assert.equal(parseRecordPaymentInput({ ...valid, paymentMethod: "cheque" }), null);
  assert.equal(parseRecordPaymentInput({ ...valid, receiptNumber: "OLO-RCP-000001" }), null);
  assert.equal(parseRecordPaymentInput({ ...valid, invoiceId: "550e8400-e29b-41d4-a716-446655440000" }), null);
  assert.equal(parseRecordPaymentInput({ ...valid, allocations: [] }), null);
  assert.equal(parseRecordPaymentInput({ ...valid, payerPhone: 712345678 }), null);
  assert.equal(parseRecordPaymentInput({ ...valid, externalReference: "x".repeat(101) }), null);
});
