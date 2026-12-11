import {
  classifyStkPushFailure,
  type StkPushFailureReason,
} from "./stk-push-failure";

const OAUTH_URL =
  "https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials";
const STK_PUSH_URL =
  "https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest";
const STK_QUERY_URL =
  "https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query";
const TRANSACTION_STATUS_URL =
  "https://api.safaricom.co.ke/mpesa/transactionstatus/v1/query";

export type DarajaConfig = {
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  shortCode: string;
  callbackUrl: string;
};

export type DarajaStkPushRequest = {
  amount: string;
  phoneNumber: string;
  accountReference: string;
};

export type DarajaStkPushResult =
  | {
      kind: "accepted";
      checkoutRequestId: string;
      merchantRequestId: string;
    }
  | { kind: "rejected" }
  | { kind: "ambiguous" };

export type DarajaStkQueryRequest = {
  checkoutRequestId: string;
  merchantRequestId: string;
};

export type DarajaStkQueryResult =
  | { kind: "completed" }
  | {
      kind: "failed";
      resultCode: number;
      failureReason: StkPushFailureReason;
    }
  | { kind: "ambiguous" };

export type DarajaTransactionStatusConfig = DarajaConfig & {
  initiatorName: string;
  securityCredential: string;
};

export type DarajaTransactionStatusRequest = {
  receiptNumber: string;
  resultUrl: string;
  queueTimeoutUrl: string;
};

export type DarajaTransactionStatusResult =
  | {
      kind: "accepted";
      conversationId: string;
    }
  | { kind: "rejected" }
  | { kind: "ambiguous" };

type DarajaEnvironment = {
  CONSUMER_KEY?: string;
  CONSUMER_SECRET?: string;
  PASSKEY?: string;
  SHORT_CODE?: string;
  CALLBACK_URL?: string;
  TRANSACTION_STATUS_INITIATOR?: string;
  TRANSACTION_STATUS_SECURITY_CREDENTIAL?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getDarajaConfigIssues(
  environment: DarajaEnvironment,
): string[] {
  const issues: string[] = [];
  const consumerKey = environment.CONSUMER_KEY?.trim();
  const consumerSecret = environment.CONSUMER_SECRET?.trim();
  const passkey = environment.PASSKEY?.trim();
  const shortCode = environment.SHORT_CODE?.trim();
  const callbackUrl = environment.CALLBACK_URL?.trim();

  if (!consumerKey) issues.push("CONSUMER_KEY is missing");
  if (!consumerSecret) issues.push("CONSUMER_SECRET is missing");
  if (!passkey) issues.push("PASSKEY is missing");
  if (!shortCode) {
    issues.push("SHORT_CODE is missing");
  } else if (!/^\d{5,7}$/u.test(shortCode)) {
    issues.push("SHORT_CODE must contain 5 to 7 digits");
  }
  if (!callbackUrl) {
    issues.push("CALLBACK_URL is missing");
    return issues;
  }

  let parsedCallbackUrl: URL;
  try {
    parsedCallbackUrl = new URL(callbackUrl);
  } catch {
    issues.push("CALLBACK_URL must be a valid URL");
    return issues;
  }

  if (
    parsedCallbackUrl.protocol !== "https:" ||
    parsedCallbackUrl.pathname !== "/payments/callback" ||
    parsedCallbackUrl.search ||
    parsedCallbackUrl.hash ||
    parsedCallbackUrl.username ||
    parsedCallbackUrl.password
  ) {
    issues.push(
      "CALLBACK_URL must be HTTPS with the canonical /payments/callback path and no query or fragment",
    );
  }

  return issues;
}

export function readDarajaConfig(
  environment: DarajaEnvironment,
): DarajaConfig | null {
  const consumerKey = environment.CONSUMER_KEY?.trim();
  const consumerSecret = environment.CONSUMER_SECRET?.trim();
  const passkey = environment.PASSKEY?.trim();
  const shortCode = environment.SHORT_CODE?.trim();
  const callbackUrl = environment.CALLBACK_URL?.trim();

  if (
    getDarajaConfigIssues(environment).length > 0 ||
    !consumerKey ||
    !consumerSecret ||
    !passkey ||
    !shortCode ||
    !callbackUrl
  ) {
    return null;
  }

  let parsedCallbackUrl: URL;
  try {
    parsedCallbackUrl = new URL(callbackUrl);
  } catch {
    return null;
  }

  if (
    parsedCallbackUrl.protocol !== "https:" ||
    parsedCallbackUrl.pathname !== "/payments/callback" ||
    parsedCallbackUrl.search ||
    parsedCallbackUrl.hash ||
    parsedCallbackUrl.username ||
    parsedCallbackUrl.password
  ) {
    return null;
  }

  return {
    consumerKey,
    consumerSecret,
    passkey,
    shortCode,
    callbackUrl: parsedCallbackUrl.toString(),
  };
}

export function readDarajaTransactionStatusConfig(
  environment: DarajaEnvironment,
): DarajaTransactionStatusConfig | null {
  const baseConfig = readDarajaConfig(environment);
  const initiatorName = environment.TRANSACTION_STATUS_INITIATOR?.trim();
  const securityCredential =
    environment.TRANSACTION_STATUS_SECURITY_CREDENTIAL?.trim();
  if (!baseConfig || !initiatorName || !securityCredential) return null;

  return { ...baseConfig, initiatorName, securityCredential };
}

export function getNairobiTimestamp(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get("year");
  const month = values.get("month");
  const day = values.get("day");
  const hour = values.get("hour");
  const minute = values.get("minute");
  const second = values.get("second");

  if (!year || !month || !day || !hour || !minute || !second) {
    throw new Error("Could not format the Daraja timestamp.");
  }
  return `${year}${month}${day}${hour}${minute}${second}`;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function getDarajaAccessToken(
  config: DarajaConfig,
  fetcher: typeof fetch,
): Promise<string | null> {
  let response: Response;
  try {
    response = await fetcher(OAUTH_URL, {
      method: "GET",
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${config.consumerKey}:${config.consumerSecret}`,
        ).toString("base64")}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;
  const body = await readJson(response);
  if (!isRecord(body) || typeof body.access_token !== "string") return null;
  return body.access_token.length > 0 ? body.access_token : null;
}

function parseProviderCode(value: unknown): number | null {
  const code =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/u.test(value)
        ? Number(value)
        : Number.NaN;
  return Number.isSafeInteger(code) && code >= 0 ? code : null;
}

export async function sendDarajaStkPush(
  config: DarajaConfig,
  request: DarajaStkPushRequest,
  fetcher: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<DarajaStkPushResult> {
  const accessToken = await getDarajaAccessToken(config, fetcher);
  if (!accessToken) return { kind: "rejected" };

  const timestamp = getNairobiTimestamp(now);
  const password = Buffer.from(
    `${config.shortCode}${config.passkey}${timestamp}`,
  ).toString("base64");

  let stkResponse: Response;
  try {
    stkResponse = await fetcher(STK_PUSH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        BusinessShortCode: config.shortCode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Number(request.amount),
        PartyA: request.phoneNumber,
        PartyB: config.shortCode,
        PhoneNumber: request.phoneNumber,
        CallBackURL: config.callbackUrl,
        AccountReference: request.accountReference,
        TransactionDesc: "Water bill",
      }),
    });
  } catch {
    return { kind: "ambiguous" };
  }

  if (stkResponse.status >= 500) return { kind: "ambiguous" };
  if (!stkResponse.ok) return { kind: "rejected" };

  const stkBody = await readJson(stkResponse);
  if (!isRecord(stkBody)) return { kind: "ambiguous" };
  if (
    (typeof stkBody.ResponseCode === "string" ||
      typeof stkBody.ResponseCode === "number") &&
    String(stkBody.ResponseCode) !== "0"
  ) {
    return { kind: "rejected" };
  }

  if (
    String(stkBody.ResponseCode) !== "0" ||
    typeof stkBody.CheckoutRequestID !== "string" ||
    typeof stkBody.MerchantRequestID !== "string" ||
    stkBody.CheckoutRequestID.length === 0 ||
    stkBody.CheckoutRequestID.length > 100 ||
    stkBody.MerchantRequestID.length === 0 ||
    stkBody.MerchantRequestID.length > 100
  ) {
    return { kind: "ambiguous" };
  }

  return {
    kind: "accepted",
    checkoutRequestId: stkBody.CheckoutRequestID,
    merchantRequestId: stkBody.MerchantRequestID,
  };
}

export async function queryDarajaStkPush(
  config: DarajaConfig,
  request: DarajaStkQueryRequest,
  fetcher: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<DarajaStkQueryResult> {
  const accessToken = await getDarajaAccessToken(config, fetcher);
  if (!accessToken) return { kind: "ambiguous" };

  const timestamp = getNairobiTimestamp(now);
  const password = Buffer.from(
    `${config.shortCode}${config.passkey}${timestamp}`,
  ).toString("base64");

  let response: Response;
  try {
    response = await fetcher(STK_QUERY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        BusinessShortCode: config.shortCode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: request.checkoutRequestId,
      }),
    });
  } catch {
    return { kind: "ambiguous" };
  }

  if (!response.ok) return { kind: "ambiguous" };
  const body = await readJson(response);
  if (!isRecord(body) || parseProviderCode(body.ResponseCode) !== 0) {
    return { kind: "ambiguous" };
  }

  const resultCode = parseProviderCode(body.ResultCode);
  if (
    resultCode === null ||
    body.CheckoutRequestID !== request.checkoutRequestId ||
    body.MerchantRequestID !== request.merchantRequestId
  ) {
    return { kind: "ambiguous" };
  }

  return resultCode === 0
    ? { kind: "completed" }
    : {
        kind: "failed",
        resultCode,
        failureReason: classifyStkPushFailure(resultCode),
      };
}

export async function requestDarajaTransactionStatus(
  config: DarajaTransactionStatusConfig,
  request: DarajaTransactionStatusRequest,
  fetcher: typeof fetch = fetch,
): Promise<DarajaTransactionStatusResult> {
  const accessToken = await getDarajaAccessToken(config, fetcher);
  if (!accessToken) return { kind: "ambiguous" };

  let response: Response;
  try {
    response = await fetcher(TRANSACTION_STATUS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        Initiator: config.initiatorName,
        SecurityCredential: config.securityCredential,
        CommandID: "TransactionStatusQuery",
        TransactionID: request.receiptNumber,
        PartyA: config.shortCode,
        IdentifierType: "4",
        ResultURL: request.resultUrl,
        QueueTimeOutURL: request.queueTimeoutUrl,
        Remarks: "Customer M-Pesa receipt verification",
        Occasion: "Ololua payment",
      }),
    });
  } catch {
    return { kind: "ambiguous" };
  }

  if (response.status >= 500) return { kind: "ambiguous" };
  if (!response.ok) return { kind: "rejected" };

  const body = await readJson(response);
  if (!isRecord(body)) return { kind: "ambiguous" };
  const responseCode = parseProviderCode(body.ResponseCode);
  if (responseCode !== null && responseCode !== 0) {
    return { kind: "rejected" };
  }
  if (
    responseCode !== 0 ||
    typeof body.OriginatorConversationID !== "string" ||
    body.OriginatorConversationID.length === 0 ||
    body.OriginatorConversationID.length > 100
  ) {
    return { kind: "ambiguous" };
  }

  return {
    kind: "accepted",
    conversationId: body.OriginatorConversationID,
  };
}
