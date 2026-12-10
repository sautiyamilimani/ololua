import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStkPushCallback } from "./stk-push-callback";

test("STK callback parses identifiers and an optional receipt", () => {
  assert.deepEqual(
    parseStkPushCallback({
      Body: {
        stkCallback: {
          MerchantRequestID: "merchant-1",
          CheckoutRequestID: "checkout-1",
          ResultCode: 0,
          ResultDesc: "The service request is processed successfully.",
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 1250 },
              { Name: "MpesaReceiptNumber", Value: "QAB123XYZ" },
            ],
          },
        },
      },
    }),
    {
      checkoutRequestId: "checkout-1",
      merchantRequestId: "merchant-1",
      resultCode: 0,
      receiptNumber: "QAB123XYZ",
    },
  );

  assert.deepEqual(
    parseStkPushCallback({
      Body: {
        stkCallback: {
          MerchantRequestID: "merchant-2",
          CheckoutRequestID: "checkout-2",
          ResultCode: "1032",
          ResultDesc: "Request cancelled by user",
        },
      },
    }),
    {
      checkoutRequestId: "checkout-2",
      merchantRequestId: "merchant-2",
      resultCode: 1032,
      receiptNumber: null,
    },
  );
});

test("STK callback rejects malformed identifiers, result codes, and receipt metadata", () => {
  const callback = {
    Body: {
      stkCallback: {
        MerchantRequestID: "merchant-1",
        CheckoutRequestID: "checkout-1",
        ResultCode: 0,
        ResultDesc: "Completed",
      },
    },
  };

  for (const invalid of [
    { ...callback, Body: { stkCallback: { ...callback.Body.stkCallback, CheckoutRequestID: "" } } },
    { ...callback, Body: { stkCallback: { ...callback.Body.stkCallback, ResultCode: -1 } } },
    {
      ...callback,
      Body: {
        stkCallback: {
          ...callback.Body.stkCallback,
          CallbackMetadata: {
            Item: [
              { Name: "MpesaReceiptNumber", Value: "QAB123XYZ" },
              { Name: "MpesaReceiptNumber", Value: "QAB456XYZ" },
            ],
          },
        },
      },
    },
  ]) {
    assert.equal(parseStkPushCallback(invalid), null);
  }
});
