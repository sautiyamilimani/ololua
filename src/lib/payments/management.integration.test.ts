import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerAccountCreditEntries,
  customerMeterAccounts,
  customerMeterBillings,
  customerMeterPaymentAllocations,
  customerMeterPayments,
  customerMeterPaymentStatusChecks,
  customers,
  meterAssignments,
  meterReadings,
  meters,
  paymentAllocationReversals,
  paymentReversals,
  roles,
  serviceTariffs,
  serviceVariants,
  sessions,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getSessionPolicy } from "@/lib/auth/policy";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/auth/token";
import { recordPayment } from "./management";
import { reversePayment } from "./reversal";
import {
  checkStkPushStatus,
  initiateStkPush,
  processStkPushCallback,
  type StkPushInitiationResult,
} from "./stk-push";
import type {
  DarajaSandboxConfig,
  DarajaStkPushResult,
} from "./daraja";

const ids = {
  users: new Set<string>(),
  customers: new Set<string>(),
  accounts: new Set<string>(),
  meters: new Set<string>(),
  assignments: new Set<string>(),
  readings: new Set<string>(),
  bills: new Set<string>(),
  payments: new Set<string>(),
};

function assertLocalDatabase(): void {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl);
  const hostname = new URL(databaseUrl).hostname.toLowerCase();
  assert.ok(["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname));
}

async function createFixture(): Promise<{
  token: string;
  accountId: string;
  meterAssignmentId: string;
  oldestBillingId: string;
  secondBillingId: string;
}> {
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.roleKey, "admin")).limit(1);
  const [variant] = await db.select({ id: serviceVariants.id }).from(serviceVariants).where(eq(serviceVariants.status, "ACTIVE")).limit(1);
  const [tariff] = await db.select({ id: serviceTariffs.id, rate: serviceTariffs.rate }).from(serviceTariffs).where(eq(serviceTariffs.status, "ACTIVE")).limit(1);
  assert.ok(role && variant && tariff);

  const now = new Date();
  const userId = randomUUID();
  const token = createOpaqueToken();
  ids.users.add(userId);
  await db.insert(users).values({
    id: userId,
    fullName: "Payment Test",
    email: `payment-${userId}@example.test`,
    accountType: "staff",
    status: "active",
    emailVerifiedAt: now,
  });
  await db.insert(userRoles).values({ userId, roleId: role.id });
  const policy = getSessionPolicy("staff", ["admin"]);
  await db.insert(sessions).values({
    userId,
    tokenHash: hashOpaqueToken(token),
    createdAt: now,
    lastActivityAt: now,
    idleExpiresAt: new Date(now.getTime() + policy.idleTimeoutMs),
    expiresAt: new Date(now.getTime() + policy.idleTimeoutMs),
  });

  const customerId = randomUUID();
  ids.customers.add(customerId);
  await db.insert(customers).values({
    id: customerId,
    customerNumber: `TEST-${randomUUID().slice(0, 8)}`,
    customerType: "individual",
    fullName: "Payment Fixture",
    phone: "0700000005",
    email: `payment-fixture-${randomUUID()}@example.test`,
    status: "active",
  });

  const accountId = randomUUID();
  ids.accounts.add(accountId);
  await db.insert(customerMeterAccounts).values({
    id: accountId,
    accountNumber: `TEST-ACC-${randomUUID().slice(0, 8)}`,
    customerId,
    serviceVariantId: variant.id,
    zoneId: null,
    status: "ACTIVE",
  });

  const meterId = randomUUID();
  ids.meters.add(meterId);
  await db.insert(meters).values({
    id: meterId,
    serialNumber: `TEST-METER-${randomUUID()}`,
    status: "ACTIVE",
  });

  const assignmentId = randomUUID();
  ids.assignments.add(assignmentId);
  await db.insert(meterAssignments).values({
    id: assignmentId,
    meterId,
    customerMeterAccountId: accountId,
    initialReading: "0.000",
    assignedAt: new Date("2026-11-01T00:00:00.000Z"),
  });

  const billIds: string[] = [];
  for (let index = 0; index < 2; index += 1) {
    const readingId = randomUUID();
    ids.readings.add(readingId);
    await db.insert(meterReadings).values({
      id: readingId,
      meterAssignmentId: assignmentId,
      readingAt: new Date(index === 0 ? "2026-11-02T00:00:00.000Z" : "2026-12-03T00:00:00.000Z"),
      previousReading: index === 0 ? "0.000" : "1.000",
      currentReading: index === 0 ? "1.000" : "2.000",
      consumption: "1.000",
      submittedBy: userId,
      idempotencyKey: `payment-fixture-${randomUUID()}`,
      unusualConsumptionFlag: false,
    });

    const billingId = randomUUID();
    ids.bills.add(billingId);
    billIds.push(billingId);
    await db.insert(customerMeterBillings).values({
      id: billingId,
      invoiceNumber: `OLO-INV-${randomUUID().replace(/-/gu, "").slice(0, 8)}`,
      customerMeterAccountId: accountId,
      meterReadingId: readingId,
      serviceTariffId: tariff.id,
      billingPeriodStart: index === 0 ? "2026-11-01" : "2026-11-02",
      billingPeriodEnd: index === 0 ? "2026-11-02" : "2026-12-03",
      previousReading: index === 0 ? "0.000" : "1.000",
      currentReading: index === 0 ? "1.000" : "2.000",
      consumption: "1.000",
      tariffRate: tariff.rate,
      totalAmount: "100.00",
      issuedAt: new Date(index === 0 ? "2026-11-02T00:00:00.000Z" : "2026-12-03T00:00:00.000Z"),
      dueDate: index === 0 ? "2026-12-03" : "2026-12-17",
      status: "UNPAID",
    });
  }

  return {
    token,
    accountId,
    meterAssignmentId: assignmentId,
    oldestBillingId: billIds[0],
    secondBillingId: billIds[1],
  };
}

const stkConfig: DarajaSandboxConfig = {
  consumerKey: "test-key",
  consumerSecret: "test-secret",
  passkey: "test-passkey",
  shortCode: "174379",
  callbackUrl: "https://example.ngrok-free.app/payments/callback",
};

async function createPendingStkAttempt(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  invoiceId: string,
  amount: string,
): Promise<{
  paymentId: string;
  checkoutRequestId: string;
  merchantRequestId: string;
}> {
  const checkoutRequestId = `checkout-${randomUUID()}`;
  const merchantRequestId = `merchant-${randomUUID()}`;
  const result = await initiateStkPush(
    fixture.token,
    invoiceId,
    randomUUID(),
    { amount, phoneNumber: "254712345678" },
    stkConfig,
    async () => ({
      kind: "accepted",
      checkoutRequestId,
      merchantRequestId,
    }),
  );
  assert.equal(result.kind, "success");
  if (result.kind !== "success") {
    throw new Error("The STK fixture payment could not be created.");
  }
  assert.equal(result.replayed, false);
  ids.payments.add(result.attempt.paymentId);
  return {
    paymentId: result.attempt.paymentId,
    checkoutRequestId,
    merchantRequestId,
  };
}

afterEach(async () => {
  if (ids.payments.size > 0) {
    await db.delete(auditLogs).where(
      inArray(auditLogs.entityId, [...ids.payments]),
    );
    await db.delete(paymentAllocationReversals).where(
      inArray(paymentAllocationReversals.paymentId, [...ids.payments]),
    );
    await db.delete(paymentReversals).where(
      inArray(paymentReversals.paymentId, [...ids.payments]),
    );
    await db.delete(customerAccountCreditEntries).where(
      inArray(customerAccountCreditEntries.paymentId, [...ids.payments]),
    );
  }
  if (ids.payments.size > 0) {
    await db.delete(customerMeterPaymentStatusChecks).where(
      inArray(customerMeterPaymentStatusChecks.paymentId, [...ids.payments]),
    );
    await db.delete(customerMeterPaymentAllocations).where(
      inArray(customerMeterPaymentAllocations.paymentId, [...ids.payments]),
    );
    await db.delete(customerMeterPayments).where(
      inArray(customerMeterPayments.id, [...ids.payments]),
    );
  }
  if (ids.bills.size > 0) {
    await db.delete(customerMeterBillings).where(inArray(customerMeterBillings.id, [...ids.bills]));
  }
  if (ids.readings.size > 0) {
    await db.delete(meterReadings).where(inArray(meterReadings.id, [...ids.readings]));
  }
  if (ids.assignments.size > 0) {
    await db.delete(meterAssignments).where(inArray(meterAssignments.id, [...ids.assignments]));
  }
  if (ids.meters.size > 0) await db.delete(meters).where(inArray(meters.id, [...ids.meters]));
  if (ids.accounts.size > 0) await db.delete(customerMeterAccounts).where(inArray(customerMeterAccounts.id, [...ids.accounts]));
  if (ids.customers.size > 0) await db.delete(customers).where(inArray(customers.id, [...ids.customers]));
  if (ids.users.size > 0) {
    await db.delete(sessions).where(inArray(sessions.userId, [...ids.users]));
    await db.delete(userRoles).where(inArray(userRoles.userId, [...ids.users]));
    await db.delete(users).where(inArray(users.id, [...ids.users]));
  }
  for (const set of Object.values(ids)) set.clear();
});

function hasPostgresConstraint(
  error: unknown,
  code: string,
  constraint: string,
): boolean {
  function matches(value: unknown): boolean {
    return (
      typeof value === "object" &&
      value !== null &&
      "code" in value &&
      value.code === code &&
      "constraint" in value &&
      value.constraint === constraint
    );
  }
  if (matches(error)) return true;
  return (
    typeof error === "object" &&
    error !== null &&
    "cause" in error &&
    matches(error.cause)
  );
}

test("pending M-Pesa payments allow a null paid timestamp and retain amount checks", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const paymentId = randomUUID();
  ids.payments.add(paymentId);

  await db.insert(customerMeterPayments).values({
    id: paymentId,
    receiptNumber: `PENDING-${paymentId.slice(0, 8)}`,
    idempotencyKey: randomUUID(),
    customerMeterAccountId: fixture.accountId,
    amount: "100.00",
    paymentMethod: "mpesa",
    status: "PENDING",
    paidAt: null,
    payerPhone: "0712345678",
  });

  const [pendingPayment] = await db
    .select({ paidAt: customerMeterPayments.paidAt })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, paymentId))
    .limit(1);
  assert.ok(pendingPayment);
  assert.equal(pendingPayment.paidAt, null);

  const invalidPaymentId = randomUUID();
  ids.payments.add(invalidPaymentId);
  await assert.rejects(
    db.insert(customerMeterPayments).values({
      id: invalidPaymentId,
      receiptNumber: `PENDING-${invalidPaymentId.slice(0, 8)}`,
      idempotencyKey: randomUUID(),
      customerMeterAccountId: fixture.accountId,
      amount: "0.00",
      paymentMethod: "mpesa",
      status: "PENDING",
      paidAt: null,
    }),
    (error: unknown) =>
      hasPostgresConstraint(
        error,
        "23514",
        "customer_meter_payments_amount_check",
      ),
  );
});

test("pending M-Pesa invoice targets must belong to the same account", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const otherFixture = await createFixture();
  const paymentId = randomUUID();
  ids.payments.add(paymentId);

  await db.insert(customerMeterPayments).values({
    id: paymentId,
    receiptNumber: `PENDING-${paymentId.slice(0, 8)}`,
    idempotencyKey: randomUUID(),
    customerMeterAccountId: fixture.accountId,
    requestedBillingId: fixture.oldestBillingId,
    amount: "100.00",
    paymentMethod: "mpesa",
    status: "PENDING",
    paidAt: null,
    payerPhone: "0712345678",
  });

  const [pendingPayment] = await db
    .select({ requestedBillingId: customerMeterPayments.requestedBillingId })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, paymentId))
    .limit(1);
  assert.equal(pendingPayment?.requestedBillingId, fixture.oldestBillingId);

  const crossAccountPaymentId = randomUUID();
  ids.payments.add(crossAccountPaymentId);
  await assert.rejects(
    db.insert(customerMeterPayments).values({
      id: crossAccountPaymentId,
      receiptNumber: `PENDING-${crossAccountPaymentId.slice(0, 8)}`,
      idempotencyKey: randomUUID(),
      customerMeterAccountId: fixture.accountId,
      requestedBillingId: otherFixture.oldestBillingId,
      amount: "100.00",
      paymentMethod: "mpesa",
      status: "PENDING",
      paidAt: null,
      payerPhone: "0712345678",
    }),
    (error: unknown) =>
      hasPostgresConstraint(
        error,
        "23503",
        "customer_meter_payments_requested_billing_account_fk",
      ),
  );
});

test("STK Push stores a pending invoice payment and never resends an idempotent prompt", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const idempotencyKey = randomUUID();
  const config: DarajaSandboxConfig = {
    consumerKey: "test-key",
    consumerSecret: "test-secret",
    passkey: "test-passkey",
    shortCode: "174379",
    callbackUrl: "https://example.ngrok-free.app/payments/callback",
  };
  let providerCalls = 0;
  const sender = async (): Promise<DarajaStkPushResult> => {
    providerCalls += 1;
    return {
      kind: "accepted",
      checkoutRequestId: "ws_CO_test",
      merchantRequestId: "mr_test",
    };
  };

  const result: StkPushInitiationResult = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    idempotencyKey,
    { amount: "250", phoneNumber: "254712345678" },
    config,
    sender,
  );
  assert.equal(result.kind, "success");
  if (result.kind !== "success") return;
  ids.payments.add(result.attempt.paymentId);

  assert.equal(result.attempt.status, "PENDING");
  assert.equal(result.attempt.amount, "250");
  assert.equal(result.attempt.outstandingAmount, "100.00");
  assert.equal(result.replayed, false);
  assert.equal(providerCalls, 1);

  const [storedPayment] = await db
    .select({
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
      requestedBillingId: customerMeterPayments.requestedBillingId,
      checkoutRequestId: customerMeterPayments.checkoutRequestId,
      merchantRequestId: customerMeterPayments.merchantRequestId,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, result.attempt.paymentId))
    .limit(1);
  assert.equal(storedPayment?.status, "PENDING");
  assert.equal(storedPayment?.paidAt, null);
  assert.equal(storedPayment?.requestedBillingId, fixture.oldestBillingId);
  assert.equal(storedPayment?.checkoutRequestId, "ws_CO_test");
  assert.equal(storedPayment?.merchantRequestId, "mr_test");

  const allocations = await db
    .select({ paymentId: customerMeterPaymentAllocations.paymentId })
    .from(customerMeterPaymentAllocations)
    .where(eq(customerMeterPaymentAllocations.paymentId, result.attempt.paymentId));
  assert.equal(allocations.length, 0);

  const replay = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    idempotencyKey,
    { amount: "250", phoneNumber: "254712345678" },
    config,
    sender,
  );
  assert.equal(replay.kind, "success");
  if (replay.kind === "success") assert.equal(replay.replayed, true);
  assert.equal(providerCalls, 1);

  const reusedKey = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    idempotencyKey,
    { amount: "251", phoneNumber: "254712345678" },
    config,
    sender,
  );
  assert.deepEqual(reusedKey, { kind: "idempotency-key-reused" });
  assert.equal(providerCalls, 1);

  const secondKey = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    randomUUID(),
    { amount: "250", phoneNumber: "254712345678" },
    config,
    sender,
  );
  assert.deepEqual(secondKey, { kind: "payment-request-pending" });
  assert.equal(providerCalls, 1);

  const missingConfigKey = randomUUID();
  const unavailable = await initiateStkPush(
    fixture.token,
    fixture.secondBillingId,
    missingConfigKey,
    { amount: "50", phoneNumber: "254712345678" },
    null,
    async () => {
      throw new Error("Missing configuration must not contact Daraja.");
    },
  );
  assert.deepEqual(unavailable, { kind: "provider-unavailable" });
  const unconfiguredPayments = await db
    .select({ id: customerMeterPayments.id })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.idempotencyKey, missingConfigKey));
  assert.equal(unconfiguredPayments.length, 0);
});

test("STK provider rejection fails the attempt while ambiguous results stay pending", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const config: DarajaSandboxConfig = {
    consumerKey: "test-key",
    consumerSecret: "test-secret",
    passkey: "test-passkey",
    shortCode: "174379",
    callbackUrl: "https://example.ngrok-free.app/payments/callback",
  };
  const rejectedKey = randomUUID();
  const rejected = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    rejectedKey,
    { amount: "50", phoneNumber: "254712345678" },
    config,
    async () => ({ kind: "rejected" }),
  );
  assert.deepEqual(rejected, { kind: "provider-rejected" });

  const [failedPayment] = await db
    .select({
      id: customerMeterPayments.id,
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.idempotencyKey, rejectedKey))
    .limit(1);
  assert.ok(failedPayment);
  ids.payments.add(failedPayment.id);
  assert.equal(failedPayment.status, "FAILED");
  assert.equal(failedPayment.paidAt, null);

  const ambiguousKey = randomUUID();
  const ambiguous = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    ambiguousKey,
    { amount: "50", phoneNumber: "254712345678" },
    config,
    async () => ({ kind: "ambiguous" }),
  );
  assert.deepEqual(ambiguous, { kind: "provider-ambiguous" });

  const [pendingPayment] = await db
    .select({
      id: customerMeterPayments.id,
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.idempotencyKey, ambiguousKey))
    .limit(1);
  assert.ok(pendingPayment);
  ids.payments.add(pendingPayment.id);
  assert.equal(pendingPayment.status, "PENDING");
  assert.equal(pendingPayment.paidAt, null);

  const replay = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    ambiguousKey,
    { amount: "50", phoneNumber: "254712345678" },
    config,
    async () => {
      throw new Error("A pending retry must not send another STK prompt.");
    },
  );
  assert.equal(replay.kind, "success");
  if (replay.kind === "success") assert.equal(replay.attempt.status, "PENDING");
});

test("a provider-confirmed failed STK status marks the attempt retryable", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const attempt = await createPendingStkAttempt(
    fixture,
    fixture.oldestBillingId,
    "50",
  );
  let queryCalls = 0;

  const result = await checkStkPushStatus(
    fixture.token,
    fixture.oldestBillingId,
    attempt.paymentId,
    stkConfig,
    async (_config, request) => {
      queryCalls += 1;
      assert.deepEqual(request, {
        checkoutRequestId: attempt.checkoutRequestId,
        merchantRequestId: attempt.merchantRequestId,
      });
      return {
        kind: "failed",
        resultCode: 1032,
        failureReason: "USER_CANCELLED",
      };
    },
  );

  assert.equal(result.kind, "provider-failed");
  if (result.kind === "provider-failed") {
    assert.equal(
      result.failureMessage,
      "Cancelled by user. The customer cancelled the M-Pesa prompt. Resend only if they ask.",
    );
  }
  assert.equal(queryCalls, 1);
  const [payment] = await db
    .select({
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, attempt.paymentId))
    .limit(1);
  assert.equal(payment?.status, "FAILED");
  assert.equal(payment?.paidAt, null);
  const [failureCheck] = await db
    .select({
      resultCode: customerMeterPaymentStatusChecks.resultCode,
      resultDescription: customerMeterPaymentStatusChecks.resultDescription,
    })
    .from(customerMeterPaymentStatusChecks)
    .where(eq(customerMeterPaymentStatusChecks.paymentId, attempt.paymentId))
    .limit(1);
  assert.deepEqual(failureCheck, {
    resultCode: "1032",
    resultDescription:
      "Cancelled by user. The customer cancelled the M-Pesa prompt. Resend only if they ask.",
  });
});

test("a provider-confirmed completed STK status settles before its callback receipt", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const attempt = await createPendingStkAttempt(
    fixture,
    fixture.oldestBillingId,
    "50",
  );

  const result = await checkStkPushStatus(
    fixture.token,
    fixture.oldestBillingId,
    attempt.paymentId,
    stkConfig,
    async () => ({ kind: "completed" }),
  );

  assert.equal(result.kind, "provider-completed");
  const [payment] = await db
    .select({
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
      externalReference: customerMeterPayments.externalReference,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, attempt.paymentId))
    .limit(1);
  assert.equal(payment?.status, "COMPLETED");
  assert.ok(payment?.paidAt);
  assert.equal(payment?.externalReference, null);
});

test("an ambiguous STK request cannot be queried or retried automatically", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const idempotencyKey = randomUUID();
  const result = await initiateStkPush(
    fixture.token,
    fixture.oldestBillingId,
    idempotencyKey,
    { amount: "50", phoneNumber: "254712345678" },
    stkConfig,
    async () => ({ kind: "ambiguous" }),
  );
  assert.deepEqual(result, { kind: "provider-ambiguous" });

  const [payment] = await db
    .select({
      id: customerMeterPayments.id,
      status: customerMeterPayments.status,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.idempotencyKey, idempotencyKey))
    .limit(1);
  assert.ok(payment);
  ids.payments.add(payment.id);
  assert.equal(payment.status, "PENDING");

  let queryCalls = 0;
  const checkResult = await checkStkPushStatus(
    fixture.token,
    fixture.oldestBillingId,
    payment.id,
    stkConfig,
    async () => {
      queryCalls += 1;
      throw new Error("An attempt without provider IDs cannot be queried.");
    },
  );
  assert.deepEqual(checkResult, { kind: "not-queryable" });
  assert.equal(queryCalls, 0);
});

test("STK callback verifies and settles once, allocating the balance and crediting the excess", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const attempt = await createPendingStkAttempt(
    fixture,
    fixture.oldestBillingId,
    "250",
  );
  const callback = {
    checkoutRequestId: attempt.checkoutRequestId,
    merchantRequestId: attempt.merchantRequestId,
    resultCode: 0,
    receiptNumber: `Q${randomUUID().replace(/-/gu, "").slice(0, 9).toUpperCase()}`,
  };
  let queryCalls = 0;
  const query = async (
    _config: DarajaSandboxConfig,
    request: { checkoutRequestId: string; merchantRequestId: string },
  ) => {
    queryCalls += 1;
    assert.deepEqual(request, {
      checkoutRequestId: attempt.checkoutRequestId,
      merchantRequestId: attempt.merchantRequestId,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { kind: "completed" as const };
  };

  const settled = await processStkPushCallback(callback, stkConfig, query);
  assert.deepEqual(settled, {
    kind: "settled",
    outstandingAmount: "0.00",
  });
  const duplicate = await processStkPushCallback(
    callback,
    stkConfig,
    async () => {
      throw new Error("A terminal callback must not query Daraja again.");
    },
  );
  assert.deepEqual(duplicate, { kind: "duplicate" });
  assert.equal(queryCalls, 1);

  const [payment] = await db
    .select({
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
      externalReference: customerMeterPayments.externalReference,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.id, attempt.paymentId))
    .limit(1);
  assert.equal(payment?.status, "COMPLETED");
  assert.ok(payment?.paidAt);
  assert.equal(payment?.externalReference, callback.receiptNumber);

  const allocations = await db
    .select({
      amount: customerMeterPaymentAllocations.allocatedAmount,
    })
    .from(customerMeterPaymentAllocations)
    .where(eq(customerMeterPaymentAllocations.paymentId, attempt.paymentId));
  assert.deepEqual(allocations, [{ amount: "100.00" }]);

  const credits = await db
    .select({
      amount: customerAccountCreditEntries.amount,
      meterAssignmentId: customerAccountCreditEntries.meterAssignmentId,
      creditScope: customerAccountCreditEntries.creditScope,
    })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.paymentId, attempt.paymentId));
  assert.deepEqual(credits, [
    {
      amount: "150.00",
      meterAssignmentId: fixture.meterAssignmentId,
      creditScope: "METER_ASSIGNMENT",
    },
  ]);

  const [invoice] = await db
    .select({ status: customerMeterBillings.status })
    .from(customerMeterBillings)
    .where(eq(customerMeterBillings.id, fixture.oldestBillingId))
    .limit(1);
  assert.equal(invoice?.status, "PAID");

});

test("confirmed payment for a cancelled invoice is credited without changing the invoice", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const attempt = await createPendingStkAttempt(
    fixture,
    fixture.oldestBillingId,
    "75",
  );
  await db
    .update(customerMeterBillings)
    .set({ status: "CANCELLED" })
    .where(eq(customerMeterBillings.id, fixture.oldestBillingId));

  const receiptNumber = `Q${randomUUID().replace(/-/gu, "").slice(0, 9).toUpperCase()}`;
  const result = await processStkPushCallback(
    {
      checkoutRequestId: attempt.checkoutRequestId,
      merchantRequestId: attempt.merchantRequestId,
      resultCode: 0,
      receiptNumber,
    },
    stkConfig,
    async () => ({ kind: "completed" }),
  );
  assert.deepEqual(result, {
    kind: "settled",
    outstandingAmount: "0.00",
  });

  const allocations = await db
    .select({ paymentId: customerMeterPaymentAllocations.paymentId })
    .from(customerMeterPaymentAllocations)
    .where(eq(customerMeterPaymentAllocations.paymentId, attempt.paymentId));
  assert.equal(allocations.length, 0);

  const [credit] = await db
    .select({
      amount: customerAccountCreditEntries.amount,
      meterAssignmentId: customerAccountCreditEntries.meterAssignmentId,
    })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.paymentId, attempt.paymentId))
    .limit(1);
  assert.equal(credit?.amount, "75.00");
  assert.equal(credit?.meterAssignmentId, fixture.meterAssignmentId);

  const [invoice] = await db
    .select({ status: customerMeterBillings.status })
    .from(customerMeterBillings)
    .where(eq(customerMeterBillings.id, fixture.oldestBillingId))
    .limit(1);
  assert.equal(invoice?.status, "CANCELLED");
});

test("STK callback failures are terminal only after query confirmation", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const failedAttempt = await createPendingStkAttempt(
    fixture,
    fixture.oldestBillingId,
    "50",
  );
  const pendingAttempt = await createPendingStkAttempt(
    fixture,
    fixture.secondBillingId,
    "50",
  );

  const unmatched = await processStkPushCallback(
    {
      checkoutRequestId: failedAttempt.checkoutRequestId,
      merchantRequestId: "different-merchant-request",
      resultCode: 1,
      receiptNumber: null,
    },
    stkConfig,
    async () => {
      throw new Error("An unmatched callback must not query Daraja.");
    },
  );
  assert.deepEqual(unmatched, { kind: "unmatched" });

  const failed = await processStkPushCallback(
    {
      checkoutRequestId: failedAttempt.checkoutRequestId,
      merchantRequestId: failedAttempt.merchantRequestId,
      resultCode: 0,
      receiptNumber: null,
    },
    stkConfig,
    async () => ({
      kind: "failed",
      resultCode: 1,
      failureReason: "INSUFFICIENT_FUNDS",
    }),
  );
  assert.deepEqual(failed, { kind: "failed" });

  const failureChecks = await db
    .select({
      resultCode: customerMeterPaymentStatusChecks.resultCode,
      resultDescription: customerMeterPaymentStatusChecks.resultDescription,
    })
    .from(customerMeterPaymentStatusChecks)
    .where(eq(customerMeterPaymentStatusChecks.paymentId, failedAttempt.paymentId));
  assert.deepEqual(failureChecks, [
    {
      resultCode: "1",
      resultDescription:
        "Not enough M-Pesa balance. Ask the customer to top up, then resend the prompt.",
    },
  ]);

  const retryable = await processStkPushCallback(
    {
      checkoutRequestId: pendingAttempt.checkoutRequestId,
      merchantRequestId: pendingAttempt.merchantRequestId,
      resultCode: 1,
      receiptNumber: null,
    },
    stkConfig,
    async () => ({ kind: "ambiguous" }),
  );
  assert.deepEqual(retryable, { kind: "retryable" });

  const missingReceipt = await processStkPushCallback(
    {
      checkoutRequestId: pendingAttempt.checkoutRequestId,
      merchantRequestId: pendingAttempt.merchantRequestId,
      resultCode: 0,
      receiptNumber: null,
    },
    stkConfig,
    async () => ({ kind: "completed" }),
  );
  assert.deepEqual(missingReceipt, {
    kind: "settled",
    outstandingAmount: "50.00",
  });

  const payments = await db
    .select({
      id: customerMeterPayments.id,
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
    })
    .from(customerMeterPayments)
    .where(
      inArray(customerMeterPayments.id, [
        failedAttempt.paymentId,
        pendingAttempt.paymentId,
      ]),
    );
  const failedPayment = payments.find(
    (payment) => payment.id === failedAttempt.paymentId,
  );
  const completedPayment = payments.find(
    (payment) => payment.id === pendingAttempt.paymentId,
  );
  assert.equal(failedPayment?.status, "FAILED");
  assert.equal(failedPayment?.paidAt, null);
  assert.equal(completedPayment?.status, "COMPLETED");
  assert.ok(completedPayment?.paidAt);
});

test("invoice payments are capped, idempotent, and retain meter credit", async () => {
  assertLocalDatabase();
  const fixture = await createFixture();
  const idempotencyKey = randomUUID();

  const request = {
    amount: "250.00",
    paymentMethod: "mpesa" as const,
    externalReference: null,
    payerPhone: null,
    notes: null,
  };
  const payment = await recordPayment(
    fixture.token,
    fixture.oldestBillingId,
    idempotencyKey,
    request,
  );
  assert.equal(payment.kind, "success");
  if (payment.kind === "success") {
    ids.payments.add(payment.paymentId);
    const [storedPayment] = await db
      .select({ paymentMethod: customerMeterPayments.paymentMethod })
      .from(customerMeterPayments)
      .where(eq(customerMeterPayments.id, payment.paymentId))
      .limit(1);
    assert.equal(storedPayment?.paymentMethod, "mpesa");
    assert.equal(payment.paymentStatus, "COMPLETED");
    assert.equal(payment.paidAt instanceof Date, true);
    assert.equal(payment.allocatedAmount, "100.00");
    assert.equal(payment.unallocatedAmount, "150.00");
    assert.equal(payment.outstandingAmount, "0.00");
    assert.equal(payment.invoiceStatus, "PAID");
    assert.equal(payment.replayed, false);

    const replay = await recordPayment(
      fixture.token,
      fixture.oldestBillingId,
      idempotencyKey,
      request,
    );
    assert.equal(replay.kind, "success");
    if (replay.kind === "success") {
      assert.equal(replay.paymentId, payment.paymentId);
      assert.equal(replay.paymentStatus, payment.paymentStatus);
      assert.equal(replay.paidAt.toISOString(), payment.paidAt.toISOString());
      assert.equal(replay.replayed, true);
    }

    const reused = await recordPayment(
      fixture.token,
      fixture.secondBillingId,
      idempotencyKey,
      request,
    );
    assert.deepEqual(reused, { kind: "idempotency-key-reused" });

    const reversed = await reversePayment(
      fixture.token,
      payment.paymentId,
      "Payment returned",
    );
    assert.equal(reversed.kind, "success");
    if (reversed.kind === "success") {
      assert.equal(reversed.reversedAllocationAmount, "100.00");
      assert.equal(reversed.restoredCreditAmount, "150.00");
    }

    const reversedBills = await db
      .select({ status: customerMeterBillings.status })
      .from(customerMeterBillings)
      .where(inArray(customerMeterBillings.id, [
        fixture.oldestBillingId,
        fixture.secondBillingId,
      ]));
    assert.deepEqual(
      reversedBills.map((row) => row.status).sort(),
      ["UNPAID", "UNPAID"],
    );
  }

  const credit = await recordPayment(
    fixture.token,
    fixture.secondBillingId,
    randomUUID(),
    { ...request, amount: "75.00" },
  );
  assert.equal(credit.kind, "success");
  if (credit.kind === "success") ids.payments.add(credit.paymentId);
});
