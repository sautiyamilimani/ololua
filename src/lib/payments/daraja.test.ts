import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getNairobiTimestamp,
  getDarajaConfigIssues,
  queryDarajaStkPush,
  readDarajaConfig,
  sendDarajaStkPush,
  type DarajaConfig,
} from "./daraja";
import {
  getDarajaCallbackSourceIp,
  parseDarajaCallbackAllowedIps,
} from "./daraja-callback-ip";

const config: DarajaConfig = {
  consumerKey: "test-consumer-key",
  consumerSecret: "test-consumer-secret",
  passkey: "test-passkey",
  shortCode: "174379",
  callbackUrl: "https://example.ngrok-free.app/payments/callback",
};

test("Daraja STK requests use production endpoints and PayBill parameters", async () => {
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
    "https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials",
  );
  assert.equal(
    calls[0]?.init?.headers &&
      new Headers(calls[0].init.headers).get("authorization"),
    `Basic ${Buffer.from("test-consumer-key:test-consumer-secret").toString("base64")}`,
  );
  assert.equal(
    calls[1]?.url,
    "https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
  );

  const body = JSON.parse(String(calls[1]?.init?.body)) as Record<
    string,
    unknown
  >;
  const timestamp = "20261205050000";
  assert.equal(body.BusinessShortCode, "174379");
  assert.equal(body.Password, Buffer.from(`174379test-passkey${timestamp}`).toString("base64"));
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

test("Daraja STK Query uses production endpoints and confirms final results", async () => {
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
    "https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query",
  );
  const body = JSON.parse(String(calls[1]?.init?.body)) as Record<
    string,
    unknown
  >;
  assert.equal(body.BusinessShortCode, "174379");
  assert.equal(body.Timestamp, "20261205050000");
  assert.equal(
    body.Password,
    Buffer.from("174379test-passkey20261205050000").toString("base64"),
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
    CONSUMER_KEY: "test-consumer-key",
    CONSUMER_SECRET: "test-consumer-secret",
    PASSKEY: "test-passkey",
    SHORT_CODE: "174379",
    CALLBACK_URL: config.callbackUrl,
  };
  assert.deepEqual(readDarajaConfig(environment), config);
  assert.deepEqual(
    readDarajaConfig({ ...environment, SHORT_CODE: "1234567" }),
    { ...config, shortCode: "1234567" },
  );
  assert.equal(
    readDarajaConfig({ ...environment, SHORT_CODE: "12345678" }),
    null,
  );
  assert.equal(
    readDarajaConfig({
      ...environment,
      CALLBACK_URL: "http://localhost:3000/payments/callback/",
    }),
    null,
  );
  assert.equal(
    readDarajaConfig({
      ...environment,
      CALLBACK_URL: "https://example.ngrok-free.app/wrong-path",
    }),
    null,
  );
  assert.equal(
    readDarajaConfig({
      ...environment,
      CALLBACK_URL: "https://example.ngrok-free.app/payments/callback/",
    }),
    null,
  );
});

test("Daraja configuration diagnostics report field issues without values", () => {
  const issues = getDarajaConfigIssues({
    CONSUMER_KEY: "private-consumer-key",
    CONSUMER_SECRET: "private-consumer-secret",
    PASSKEY: "private-passkey",
    SHORT_CODE: "abc",
    CALLBACK_URL: "http://localhost:3000/payments/callback",
  });

  assert.deepEqual(issues, [
    "SHORT_CODE must contain 5 to 7 digits",
    "CALLBACK_URL must be HTTPS with the canonical /payments/callback path and no query or fragment",
  ]);
  assert.equal(JSON.stringify(issues).includes("private-"), false);
  assert.deepEqual(
    getDarajaConfigIssues({
      CONSUMER_KEY: "",
      CONSUMER_SECRET: "",
      PASSKEY: "",
      SHORT_CODE: "",
      CALLBACK_URL: "",
    }),
    [
      "CONSUMER_KEY is missing",
      "CONSUMER_SECRET is missing",
      "PASSKEY is missing",
      "SHORT_CODE is missing",
      "CALLBACK_URL is missing",
    ],
  );
});

test("Daraja callback IP allowlist parses addresses and checks Vercel source IP", () => {
  const safaricomIps = [
    "196.201.214.200",
    "196.201.214.206",
    "196.201.213.114",
    "196.201.214.207",
    "196.201.214.208",
    "196.201.213.44",
    "196.201.212.127",
    "196.201.212.138",
    "196.201.212.129",
    "196.201.212.136",
    "196.201.212.74",
    "196.201.212.69",
  ];
  const allowedIps = parseDarajaCallbackAllowedIps(safaricomIps.join(","));
  assert.deepEqual([...(allowedIps ?? new Set<string>()).values()], safaricomIps);
  assert.equal(
    parseDarajaCallbackAllowedIps("196.201.214.200,not-an-ip"),
    null,
  );
  assert.equal(parseDarajaCallbackAllowedIps(""), null);

  const request = new Request("https://example.test/payments/callback", {
    headers: {
      "x-forwarded-for": "196.201.214.200",
      "x-real-ip": "203.0.113.5",
    },
  });
  assert.equal(getDarajaCallbackSourceIp(request), "196.201.214.200");
  assert.equal(allowedIps?.has(getDarajaCallbackSourceIp(request) ?? ""), true);

  const spoofedHeaderRequest = new Request(
    "https://example.test/payments/callback",
    {
      headers: {
        "x-forwarded-for": "203.0.113.5",
        "x-real-ip": "196.201.214.200",
      },
    },
  );
  assert.equal(
    allowedIps?.has(getDarajaCallbackSourceIp(spoofedHeaderRequest) ?? ""),
    false,
  );
});
