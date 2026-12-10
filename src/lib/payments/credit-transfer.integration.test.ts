import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerAccountCreditEntries,
  customerAccountCreditTransfers,
  customerMeterPayments,
  customerMeterAccounts,
  customers,
  meterAssignments,
  meters,
  roles,
  serviceVariants,
  sessions,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getSessionPolicy } from "@/lib/auth/policy";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/auth/token";
import { transferCreditInstantly } from "./credit-transfer";
import {
  confirmCrossCustomerTransfer,
  expirePendingCreditTransfers,
  requestCrossCustomerTransfer,
  revokeCrossCustomerTransfer,
} from "./credit-transfer";

const ids = {
  users: new Set<string>(),
  customers: new Set<string>(),
  accounts: new Set<string>(),
  meters: new Set<string>(),
  assignments: new Set<string>(),
  variants: new Set<string>(),
  payments: new Set<string>(),
  transfers: new Set<string>(),
};

function assertLocalDatabase(): void {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl);
  const hostname = new URL(databaseUrl).hostname.toLowerCase();
  assert.ok(["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname));
}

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

async function createFixture(sameCustomer: boolean) {
  const [role] = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.roleKey, "admin"))
    .limit(1);
  const [variant] = await db
    .select({
      id: serviceVariants.id,
      serviceTypeId: serviceVariants.serviceTypeId,
      unitId: serviceVariants.unitId,
    })
    .from(serviceVariants)
    .where(eq(serviceVariants.status, "ACTIVE"))
    .limit(1);
  assert.ok(role && variant);

  const now = new Date();
  const userId = randomUUID();
  const token = createOpaqueToken();
  ids.users.add(userId);
  await db.insert(users).values({
    id: userId,
    fullName: "Credit Transfer Test",
    email: `credit-transfer-${userId}@example.test`,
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
    fullName: "Transfer Customer",
    phone: "0700000006",
    email: `transfer-${randomUUID()}@example.test`,
    status: "active",
  });

  const secondCustomerId = sameCustomer
    ? customerId
    : randomUUID();
  if (!sameCustomer) {
    ids.customers.add(secondCustomerId);
    await db.insert(customers).values({
      id: secondCustomerId,
      customerNumber: `TEST-${randomUUID().slice(0, 8)}`,
      customerType: "individual",
      fullName: "Other Transfer Customer",
      phone: "0700000007",
      email: `other-transfer-${randomUUID()}@example.test`,
      status: "active",
    });
  }

  const sourceId = randomUUID();
  const destinationId = randomUUID();
  ids.accounts.add(sourceId);
  ids.accounts.add(destinationId);
  const destinationVariantId = sameCustomer ? randomUUID() : variant.id;
  if (sameCustomer) {
    ids.variants.add(destinationVariantId);
    await db.insert(serviceVariants).values({
      id: destinationVariantId,
      serviceTypeId: variant.serviceTypeId,
      unitId: variant.unitId,
      variantCode: `TEST-TRANSFER-${randomUUID().slice(0, 8)}`,
      variantName: "Credit Transfer Test Service",
      status: "ACTIVE",
    });
  }
  await db.insert(customerMeterAccounts).values([
    {
      id: sourceId,
      accountNumber: `TEST-ACC-${randomUUID().slice(0, 8)}`,
      customerId,
      serviceVariantId: variant.id,
      zoneId: null,
      status: "ACTIVE",
    },
    {
      id: destinationId,
      accountNumber: `TEST-ACC-${randomUUID().slice(0, 8)}`,
      customerId: secondCustomerId,
      serviceVariantId: destinationVariantId,
      zoneId: null,
      status: "ACTIVE",
    },
  ]);

  const sourceMeterId = randomUUID();
  const destinationMeterId = randomUUID();
  ids.meters.add(sourceMeterId);
  ids.meters.add(destinationMeterId);
  await db.insert(meters).values([
    {
      id: sourceMeterId,
      serialNumber: `TEST-METER-${randomUUID()}`,
      status: "ACTIVE",
    },
    {
      id: destinationMeterId,
      serialNumber: `TEST-METER-${randomUUID()}`,
      status: "ACTIVE",
    },
  ]);
  const sourceAssignmentId = randomUUID();
  const destinationAssignmentId = randomUUID();
  ids.assignments.add(sourceAssignmentId);
  ids.assignments.add(destinationAssignmentId);
  await db.insert(meterAssignments).values([
    {
      id: sourceAssignmentId,
      meterId: sourceMeterId,
      customerMeterAccountId: sourceId,
      initialReading: "0.000",
      assignedAt: now,
    },
    {
      id: destinationAssignmentId,
      meterId: destinationMeterId,
      customerMeterAccountId: destinationId,
      initialReading: "0.000",
      assignedAt: now,
    },
  ]);

  const meterCreditPaymentId = randomUUID();
  const legacyCreditPaymentId = randomUUID();
  ids.payments.add(meterCreditPaymentId);
  ids.payments.add(legacyCreditPaymentId);
  await db.insert(customerMeterPayments).values([
    {
      id: meterCreditPaymentId,
      receiptNumber: `TEST-${randomUUID().slice(0, 12)}`,
      idempotencyKey: randomUUID(),
      customerMeterAccountId: sourceId,
      amount: "100.00",
      paymentMethod: "cash",
      status: "COMPLETED",
      paidAt: now,
    },
    {
      id: legacyCreditPaymentId,
      receiptNumber: `TEST-${randomUUID().slice(0, 12)}`,
      idempotencyKey: randomUUID(),
      customerMeterAccountId: sourceId,
      amount: "100.00",
      paymentMethod: "cash",
      status: "COMPLETED",
      paidAt: now,
    },
  ]);
  await db.insert(customerAccountCreditEntries).values({
    customerMeterAccountId: sourceId,
    creditScope: "METER_ASSIGNMENT",
    entryType: "PAYMENT_CREDIT",
    amount: "100.00",
    paymentId: meterCreditPaymentId,
    meterAssignmentId: sourceAssignmentId,
    idempotencyKey: `credit-fixture:${sourceId}`,
  });
  await db.insert(customerAccountCreditEntries).values({
    customerMeterAccountId: sourceId,
    creditScope: "ACCOUNT_LEGACY",
    entryType: "PAYMENT_CREDIT",
    amount: "100.00",
    paymentId: legacyCreditPaymentId,
    idempotencyKey: `legacy-credit-fixture:${sourceId}`,
  });

  return {
    token,
    sourceId,
    destinationId,
    sourceAssignmentId,
    destinationAssignmentId,
  };
}

afterEach(async () => {
  if (ids.transfers.size > 0) {
    await db.delete(customerAccountCreditEntries).where(
      inArray(customerAccountCreditEntries.transferId, [...ids.transfers]),
    );
  }
  await db.delete(customerAccountCreditEntries).where(
    inArray(
      customerAccountCreditEntries.customerMeterAccountId,
      [...ids.accounts],
    ),
  );
  if (ids.transfers.size > 0) {
    await db.delete(customerAccountCreditTransfers).where(
      inArray(customerAccountCreditTransfers.id, [...ids.transfers]),
    );
  }
  if (ids.assignments.size > 0) {
    await db.delete(meterAssignments).where(
      inArray(meterAssignments.id, [...ids.assignments]),
    );
  }
  if (ids.meters.size > 0) {
    await db.delete(meters).where(inArray(meters.id, [...ids.meters]));
  }
  if (ids.payments.size > 0) {
    await db.delete(customerMeterPayments).where(
      inArray(customerMeterPayments.id, [...ids.payments]),
    );
  }
  if (ids.accounts.size > 0) {
    await db.delete(customerMeterAccounts).where(
      inArray(customerMeterAccounts.id, [...ids.accounts]),
    );
  }
  if (ids.variants.size > 0) {
    await db.delete(serviceVariants).where(
      inArray(serviceVariants.id, [...ids.variants]),
    );
  }
  if (ids.customers.size > 0) {
    await db.delete(customers).where(inArray(customers.id, [...ids.customers]));
  }
  if (ids.users.size > 0) {
    await db.delete(sessions).where(inArray(sessions.userId, [...ids.users]));
    await db.delete(userRoles).where(inArray(userRoles.userId, [...ids.users]));
    await db.delete(users).where(inArray(users.id, [...ids.users]));
  }
  for (const set of Object.values(ids)) set.clear();
});

test("same-customer instant transfer succeeds and insufficient credit is rejected", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(true);

  const result = await transferCreditInstantly(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "40.00",
  );
  assert.equal(result.kind, "success");
  if (result.kind === "success") ids.transfers.add(result.transferId);

  const insufficient = await transferCreditInstantly(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "70.00",
  );
  assert.deepEqual(insufficient, { kind: "insufficient-credit" });
});

test("meter-scoped transfers cannot spend legacy account credit", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(true);

  const insufficient = await transferCreditInstantly(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "150.00",
  );
  assert.deepEqual(insufficient, { kind: "insufficient-credit" });
});

test("credit transfer constraints require correctly scoped assignments", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(false);

  await assert.rejects(
    db.insert(customerAccountCreditTransfers).values({
      fromAccountId: fixture.sourceId,
      toAccountId: fixture.destinationId,
      creditScope: "METER_ASSIGNMENT",
      fromMeterAssignmentId: null,
      toMeterAssignmentId: null,
      amount: "10.00",
      status: "PENDING",
    }),
    (error: unknown) =>
      hasPostgresConstraint(
        error,
        "23514",
        "customer_account_credit_transfers_scope_assignment_check",
      ),
  );

  await assert.rejects(
    db.insert(customerAccountCreditTransfers).values({
      fromAccountId: fixture.sourceId,
      toAccountId: fixture.destinationId,
      creditScope: "METER_ASSIGNMENT",
      fromMeterAssignmentId: fixture.sourceAssignmentId,
      toMeterAssignmentId: fixture.sourceAssignmentId,
      amount: "10.00",
      status: "PENDING",
    }),
    (error: unknown) =>
      hasPostgresConstraint(
        error,
        "23503",
        "customer_account_credit_transfers_to_assignment_fk",
      ),
  );
});

test("cross-customer instant transfer is rejected", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(false);

  const result = await transferCreditInstantly(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "40.00",
  );
  assert.deepEqual(result, { kind: "different-customers" });
});

test("cross-customer transfer stays pending until sender and recipient confirm", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(false);

  const requested = await requestCrossCustomerTransfer(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "40.00",
  );
  assert.equal(requested.kind, "success");
  if (requested.kind !== "success") return;
  ids.transfers.add(requested.transferId);

  const sender = await confirmCrossCustomerTransfer(
    "sender",
    requested.senderToken,
  );
  assert.deepEqual(sender, {
    kind: "success",
    transferId: requested.transferId,
    status: "PENDING",
  });

  const recipient = await confirmCrossCustomerTransfer(
    "recipient",
    requested.recipientToken,
  );
  assert.deepEqual(recipient, {
    kind: "success",
    transferId: requested.transferId,
    status: "CONFIRMED",
  });

  const [transfer] = await db
    .select({
      creditScope: customerAccountCreditTransfers.creditScope,
      fromMeterAssignmentId:
        customerAccountCreditTransfers.fromMeterAssignmentId,
      toMeterAssignmentId: customerAccountCreditTransfers.toMeterAssignmentId,
    })
    .from(customerAccountCreditTransfers)
    .where(eq(customerAccountCreditTransfers.id, requested.transferId))
    .limit(1);
  assert.deepEqual(transfer, {
    creditScope: "METER_ASSIGNMENT",
    fromMeterAssignmentId: fixture.sourceAssignmentId,
    toMeterAssignmentId: fixture.destinationAssignmentId,
  });
});

test("pending legacy transfers remain confirmable without assignment scopes", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(false);
  const transferId = randomUUID();
  const senderToken = createOpaqueToken();
  const recipientToken = createOpaqueToken();
  ids.transfers.add(transferId);
  await db.insert(customerAccountCreditTransfers).values({
    id: transferId,
    fromAccountId: fixture.sourceId,
    toAccountId: fixture.destinationId,
    creditScope: "ACCOUNT_LEGACY",
    fromMeterAssignmentId: null,
    toMeterAssignmentId: null,
    amount: "40.00",
    status: "PENDING",
    senderTokenHash: hashOpaqueToken(senderToken),
    recipientTokenHash: hashOpaqueToken(recipientToken),
    expiresAt: new Date(Date.now() + 60_000),
  });

  assert.equal(
    (await confirmCrossCustomerTransfer("sender", senderToken)).kind,
    "success",
  );
  const confirmed = await confirmCrossCustomerTransfer(
    "recipient",
    recipientToken,
  );
  assert.deepEqual(confirmed, {
    kind: "success",
    transferId,
    status: "CONFIRMED",
  });

  const entries = await db
    .select({
      creditScope: customerAccountCreditEntries.creditScope,
      meterAssignmentId: customerAccountCreditEntries.meterAssignmentId,
      amount: customerAccountCreditEntries.amount,
    })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.transferId, transferId));
  assert.equal(entries.length, 2);
  assert.ok(
    entries.every(
      (entry) =>
        entry.creditScope === "ACCOUNT_LEGACY" &&
        entry.meterAssignmentId === null,
    ),
  );
  assert.deepEqual(
    entries.map((entry) => entry.amount).sort(),
    ["-40.00", "40.00"],
  );
});

test("initiating staff can revoke a pending transfer without ledger movement", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(false);

  const requested = await requestCrossCustomerTransfer(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "40.00",
  );
  assert.equal(requested.kind, "success");
  if (requested.kind !== "success") return;
  ids.transfers.add(requested.transferId);

  const revoked = await revokeCrossCustomerTransfer(
    fixture.token,
    requested.transferId,
    "Destination details changed",
  );
  assert.equal(revoked.kind, "success");

  const [transfer] = await db
    .select({ status: customerAccountCreditTransfers.status })
    .from(customerAccountCreditTransfers)
    .where(eq(customerAccountCreditTransfers.id, requested.transferId))
    .limit(1);
  assert.equal(transfer?.status, "REVOKED");

  const ledgerEntries = await db
    .select({ id: customerAccountCreditEntries.id })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.transferId, requested.transferId));
  assert.equal(ledgerEntries.length, 0);
});

test("expiry marks overdue pending transfers and creates no ledger entries", async () => {
  assertLocalDatabase();
  const fixture = await createFixture(false);

  const requested = await requestCrossCustomerTransfer(
    fixture.token,
    fixture.sourceAssignmentId,
    fixture.destinationAssignmentId,
    "40.00",
  );
  assert.equal(requested.kind, "success");
  if (requested.kind !== "success") return;
  ids.transfers.add(requested.transferId);

  await db
    .update(customerAccountCreditTransfers)
    .set({ expiresAt: new Date(Date.now() - 60_000) })
    .where(eq(customerAccountCreditTransfers.id, requested.transferId));

  const expired = await expirePendingCreditTransfers(fixture.token);
  assert.equal(expired.kind, "success");
  if (expired.kind === "success") assert.ok(expired.expiredCount >= 1);

  const [transfer] = await db
    .select({ status: customerAccountCreditTransfers.status })
    .from(customerAccountCreditTransfers)
    .where(eq(customerAccountCreditTransfers.id, requested.transferId))
    .limit(1);
  assert.equal(transfer?.status, "EXPIRED");

  const ledgerEntries = await db
    .select({ id: customerAccountCreditEntries.id })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.transferId, requested.transferId));
  assert.equal(ledgerEntries.length, 0);
});
