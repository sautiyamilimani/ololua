import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getNairobiTimestamp,
  queryDarajaStkPush,
  readDarajaSandboxConfig,
  sendDarajaStkPush,
  type DarajaSandboxConfig,
} from "./daraja";

const config: DarajaSandboxConfig = {
  consumerKey: "sandbox-consumer-key",
  consumerSecret: "sandbox-consumer-secret",
  passkey: "sandbox-passkey",
  shortCode: "174379",
  callbackUrl: "https://example.ngrok-free.app/payments/callback",
};

test("Daraja STK requests use sandbox OAuth and PayBill parameters", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const responses = [
    new Response(JSON.stringify({ access_token: "sandbox-token" }), {
      status: 200,
    }),
    new Response(
      JSON.stringify({
        ResponseCode: "0",
        CheckoutRequestID: "ws_CO_test",
        MerchantRequestID: "mr_test",
      }),
      { status: 200 },
    ),
  ];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const response = responses.shift();
    assert.ok(response);
    return response;
  };
  const result = await sendDarajaStkPush(
    config,
    {
      amount: "1250",
      phoneNumber: "254712345678",
      accountReference: "INV000065",
    },
    fetcher,
    new Date("2026-12-05T02:00:00.000Z"),
  );

  assert.deepEqual(result, {
    kind: "accepted",
    checkoutRequestId: "ws_CO_test",
    merchantRequestId: "mr_test",
  });
  assert.equal(
    calls[0]?.url,
    "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials",
  );
  assert.equal(
    calls[0]?.init?.headers &&
      new Headers(calls[0].init.headers).get("authorization"),
    `Basic ${Buffer.from("sandbox-consumer-key:sandbox-consumer-secret").toString("base64")}`,
  );
  assert.equal(
    calls[1]?.url,
    "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
  );

  const body = JSON.parse(String(calls[1]?.init?.body)) as Record<
    string,
    unknown
  >;
  const timestamp = "20261205050000";
  assert.equal(body.BusinessShortCode, "174379");
  assert.equal(body.Password, Buffer.from(`174379sandbox-passkey${timestamp}`).toString("base64"));
  assert.equal(body.Timestamp, timestamp);
  assert.equal(body.TransactionType, "CustomerPayBillOnline");
  assert.equal(body.Amount, 1250);
  assert.equal(body.PartyA, "254712345678");
  assert.equal(body.PartyB, "174379");
  assert.equal(body.PhoneNumber, "254712345678");
  assert.equal(body.AccountReference, "INV000065");
  assert.equal(body.TransactionDesc, "Water bill");
  assert.equal(body.CallBackURL, config.callbackUrl);
});

test("Daraja classifies definitive rejections and ambiguous provider responses", async () => {
  let callCount = 0;
  const rejectionFetcher: typeof fetch = async () => {
    callCount += 1;
    return callCount === 1
      ? new Response(JSON.stringify({ access_token: "sandbox-token" }), {
          status: 200,
        })
      : new Response(JSON.stringify({ ResponseCode: "1" }), { status: 200 });
  };

  assert.deepEqual(
    await sendDarajaStkPush(
      config,
      { amount: "1", phoneNumber: "254712345678", accountReference: "INV1" },
      rejectionFetcher,
    ),
    { kind: "rejected" },
  );

  let ambiguousCallCount = 0;
  assert.deepEqual(
    await sendDarajaStkPush(
      config,
      { amount: "1", phoneNumber: "254712345678", accountReference: "INV1" },
      async () => {
        ambiguousCallCount += 1;
        return ambiguousCallCount === 1
          ? new Response(JSON.stringify({ access_token: "sandbox-token" }), {
              status: 200,
            })
          : new Response("upstream unavailable", { status: 503 });
      },
    ),
    { kind: "ambiguous" },
  );
});

test("Daraja STK Query uses the sandbox and confirms only matching final results", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const responses = [
    new Response(JSON.stringify({ access_token: "sandbox-token" }), {
      status: 200,
    }),
    new Response(
      JSON.stringify({
        ResponseCode: "0",
        CheckoutRequestID: "ws_CO_test",
        MerchantRequestID: "mr_test",
        ResultCode: "0",
        ResultDesc: "The service request is processed successfully.",
      }),
      { status: 200 },
    ),
  ];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const response = responses.shift();
    assert.ok(response);
    return response;
  };

  assert.deepEqual(
    await queryDarajaStkPush(
      config,
      {
        checkoutRequestId: "ws_CO_test",
        merchantRequestId: "mr_test",
      },
      fetcher,
      new Date("2026-12-05T02:00:00.000Z"),
    ),
    { kind: "completed" },
  );
  assert.equal(
    calls[1]?.url,
    "https://sandbox.safaricom.co.ke/mpesa/stkpushquery/v1/query",
  );
  const body = JSON.parse(String(calls[1]?.init?.body)) as Record<
    string,
    unknown
  >;
  assert.equal(body.BusinessShortCode, "174379");
  assert.equal(body.Timestamp, "20261205050000");
  assert.equal(
    body.Password,
    Buffer.from("174379sandbox-passkey20261205050000").toString("base64"),
  );
  assert.equal(body.CheckoutRequestID, "ws_CO_test");

  assert.deepEqual(
    await queryDarajaStkPush(
      config,
      {
        checkoutRequestId: "ws_CO_test",
        merchantRequestId: "mr_test",
      },
      async (input) =>
        String(input).includes("/oauth/")
          ? new Response(JSON.stringify({ access_token: "sandbox-token" }), {
              status: 200,
            })
          : new Response(
              JSON.stringify({
                ResponseCode: "0",
                CheckoutRequestID: "ws_CO_test",
                MerchantRequestID: "mr_test",
                ResultCode: "1032",
              }),
              { status: 200 },
            ),
    ),
    {
      kind: "failed",
      resultCode: 1032,
      failureReason: "USER_CANCELLED",
    },
  );

  assert.deepEqual(
    await queryDarajaStkPush(
      config,
      {
        checkoutRequestId: "ws_CO_test",
        merchantRequestId: "mr_test",
      },
      async (input) =>
        String(input).includes("/oauth/")
          ? new Response(JSON.stringify({ access_token: "sandbox-token" }), {
              status: 200,
            })
          : new Response(
              JSON.stringify({
                ResponseCode: "0",
                CheckoutRequestID: "ws_CO_test",
                MerchantRequestID: "mr_test",
                ResultCode: "1",
              }),
              { status: 200 },
            ),
    ),
    {
      kind: "failed",
      resultCode: 1,
      failureReason: "INSUFFICIENT_FUNDS",
    },
  );

  assert.deepEqual(
    await queryDarajaStkPush(
      config,
      {
        checkoutRequestId: "ws_CO_test",
        merchantRequestId: "mr_test",
      },
      async (input) =>
        String(input).includes("/oauth/")
          ? new Response(JSON.stringify({ access_token: "sandbox-token" }), {
              status: 200,
            })
          : new Response(
              JSON.stringify({
                ResponseCode: "0",
                CheckoutRequestID: "different-checkout",
                MerchantRequestID: "mr_test",
                ResultCode: "0",
              }),
              { status: 200 },
            ),
    ),
    { kind: "ambiguous" },
  );
});

test("Daraja timestamps are formatted in Africa/Nairobi time", () => {
  assert.equal(
    getNairobiTimestamp(new Date("2026-12-05T02:00:00.000Z")),
    "20261205050000",
  );
});

test("Daraja configuration requires the public HTTPS callback path", () => {
  const environment = {
    NODE_ENV: "test",
    CONSUMER_KEY: "sandbox-consumer-key",
    CONSUMER_SECRET: "sandbox-consumer-secret",
    PASSKEY: "sandbox-passkey",
    SHORT_CODE: "174379",
    CALLBACK_URL: config.callbackUrl,
  };
  assert.deepEqual(readDarajaSandboxConfig(environment), config);
  assert.equal(
    readDarajaSandboxConfig({
      ...environment,
      CALLBACK_URL: "http://localhost:3000/payments/callback/",
    }),
    null,
  );
  assert.equal(
    readDarajaSandboxConfig({
      ...environment,
      CALLBACK_URL: "https://example.ngrok-free.app/wrong-path",
    }),
    null,
  );
  assert.equal(
    readDarajaSandboxConfig({
      ...environment,
      CALLBACK_URL: "https://example.ngrok-free.app/payments/callback/",
    }),
    null,
  );
});
