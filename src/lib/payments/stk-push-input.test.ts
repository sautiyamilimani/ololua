import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeKenyanMobileNumber,
  parseStkPushInput,
} from "./stk-push-input";

test("STK Push input normalizes whole-KES amounts and Kenyan mobile numbers", () => {
  assert.deepEqual(
    parseStkPushInput({
      amount: "001250",
      phoneNumber: "+254 712-345-678",
    }),
    { amount: "1250", phoneNumber: "254712345678" },
  );
  assert.equal(normalizeKenyanMobileNumber("0112 345 678"), "254112345678");
});

test("STK Push input rejects fractional, out-of-range, and unknown values", () => {
  for (const value of [
    { amount: "0", phoneNumber: "0712345678" },
    { amount: "1.5", phoneNumber: "0712345678" },
    { amount: "150001", phoneNumber: "0712345678" },
    { amount: "10", phoneNumber: "0712345678", invoiceId: "untrusted" },
    { amount: "10", phoneNumber: "070000000" },
  ]) {
    assert.equal(parseStkPushInput(value), null);
  }
});
