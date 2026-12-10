import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, test } from "node:test";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerAccountCreditEntries,
  customerMeterAccounts,
  customerMeterBillings,
  customerMeterPayments,
  customerNotifications,
  customers,
  emailOutbox,
  meterAssignments,
  meterReadings,
  meters,
  roles,
  serviceVariants,
  sessions,
  settings,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getSessionPolicy } from "@/lib/auth/policy";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/auth/token";
import { submitMeterReading } from "./management";
import { correctMeterReading } from "./correction";
import { getNairobiMonthWindow, isWithinNairobiMonth } from "./state";

const fixture = {
  users: new Set<string>(),
  sessionTokens: new Set<string>(),
  customers: new Set<string>(),
  accounts: new Set<string>(),
  meters: new Set<string>(),
  assignments: new Set<string>(),
  readings: new Set<string>(),
  payments: new Set<string>(),
  emails: new Set<string>(),
};
let originalDueDays: string | null = null;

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

async function createFixture(
  roleKey = "admin",
  existingUserId?: string,
): Promise<{
  token: string;
  assignmentId: string;
  accountId: string;
  customerEmail: string;
}> {
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.roleKey, roleKey)).limit(1);
  const [variant] = await db.select({ id: serviceVariants.id }).from(serviceVariants).where(eq(serviceVariants.status, "ACTIVE")).limit(1);
  assert.ok(role && variant);
  const [existingDueSetting] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, "invoice_due_days"))
    .limit(1);
  originalDueDays = existingDueSetting?.value ?? null;
  await db.insert(settings).values({
    key: "invoice_due_days",
    value: "30",
  }).onConflictDoUpdate({
    target: settings.key,
    set: { value: "30" },
  });
  const now = new Date();

  const userId = existingUserId ?? randomUUID();
  const token = createOpaqueToken();
  if (existingUserId) {
    const [existingUser] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, existingUserId),
          eq(users.accountType, "staff"),
          eq(users.status, "active"),
          isNotNull(users.emailVerifiedAt),
        ),
      )
      .limit(1);
    assert.ok(existingUser);
  } else {
    fixture.users.add(userId);
    await db.insert(users).values({
      id: userId,
      fullName: "Meter Reading Test",
      email: `meter-reading-${userId}@example.test`,
      accountType: "staff",
      status: "active",
      emailVerifiedAt: now,
    });
    await db.insert(userRoles).values({ userId, roleId: role.id });
  }
  const policy = getSessionPolicy("staff", [roleKey]);
  await db.insert(sessions).values({
    userId,
    tokenHash: hashOpaqueToken(token),
    createdAt: now,
    lastActivityAt: now,
    idleExpiresAt: new Date(now.getTime() + policy.idleTimeoutMs),
    expiresAt: new Date(now.getTime() + policy.idleTimeoutMs),
  });
  fixture.sessionTokens.add(hashOpaqueToken(token));

  const customerId = randomUUID();
  fixture.customers.add(customerId);
  const customerEmail = `reading-${randomUUID()}@example.test`;
  await db.insert(customers).values({
    id: customerId,
    customerNumber: `TEST-${randomUUID().slice(0, 8)}`,
    customerType: "individual",
    fullName: "Meter Reading Fixture",
    phone: "0700000004",
    email: customerEmail,
    status: "active",
    emailVerifiedAt: now,
  });

  const accountId = randomUUID();
  fixture.accounts.add(accountId);
  await db.insert(customerMeterAccounts).values({
    id: accountId,
    accountNumber: `TEST-ACC-${randomUUID().slice(0, 8)}`,
    customerId,
    serviceVariantId: variant.id,
    zoneId: null,
    status: "ACTIVE",
  });

  const meterId = randomUUID();
  fixture.meters.add(meterId);
  await db.insert(meters).values({
    id: meterId,
    serialNumber: `TEST-METER-${randomUUID()}`,
    status: "ACTIVE",
  });

  const assignmentId = randomUUID();
  fixture.assignments.add(assignmentId);
  await db.insert(meterAssignments).values({
    id: assignmentId,
    meterId,
    customerMeterAccountId: accountId,
    initialReading: "0.000",
    assignedAt: now,
    assignedBy: userId,
  });

  return { token, assignmentId, accountId, customerEmail };
}

afterEach(async () => {
  if (originalDueDays !== null) {
    await db.update(settings).set({ value: originalDueDays }).where(eq(settings.key, "invoice_due_days"));
  } else {
    await db.delete(settings).where(eq(settings.key, "invoice_due_days"));
  }
  originalDueDays = null;
  if (fixture.customers.size > 0) {
    await db.delete(customerNotifications).where(
      inArray(customerNotifications.customerId, [...fixture.customers]),
    );
  }
  if (fixture.emails.size > 0) {
    await db.delete(emailOutbox).where(
      inArray(emailOutbox.recipientEmail, [...fixture.emails]),
    );
  }
  if (fixture.accounts.size > 0) {
    await db.delete(customerAccountCreditEntries).where(
      inArray(customerAccountCreditEntries.customerMeterAccountId, [...fixture.accounts]),
    );
  }
  if (fixture.payments.size > 0) {
    await db.delete(customerMeterPayments).where(
      inArray(customerMeterPayments.id, [...fixture.payments]),
    );
  }
  if (fixture.readings.size > 0) {
    await db.delete(customerMeterBillings).where(
      inArray(customerMeterBillings.meterReadingId, [...fixture.readings]),
    );
    await db.delete(auditLogs).where(inArray(auditLogs.entityId, [...fixture.readings]));
    await db.delete(meterReadings).where(inArray(meterReadings.id, [...fixture.readings]));
  }
  if (fixture.assignments.size > 0) {
    await db.delete(meterAssignments).where(inArray(meterAssignments.id, [...fixture.assignments]));
  }
  if (fixture.accounts.size > 0) {
    await db.delete(customerMeterAccounts).where(inArray(customerMeterAccounts.id, [...fixture.accounts]));
  }
  if (fixture.meters.size > 0) {
    await db.delete(meters).where(inArray(meters.id, [...fixture.meters]));
  }
  if (fixture.customers.size > 0) {
    await db.delete(customers).where(inArray(customers.id, [...fixture.customers]));
  }
  if (fixture.users.size > 0) {
    await db.delete(sessions).where(inArray(sessions.userId, [...fixture.users]));
    await db.delete(userRoles).where(inArray(userRoles.userId, [...fixture.users]));
    await db.delete(users).where(inArray(users.id, [...fixture.users]));
  }
  if (fixture.sessionTokens.size > 0) {
    await db
      .delete(sessions)
      .where(inArray(sessions.tokenHash, [...fixture.sessionTokens]));
  }
  for (const set of Object.values(fixture)) set.clear();
});

test("accepted readings are limited to one per assignment and Nairobi calendar month", async () => {
  assertLocalDatabase();
  const { token, assignmentId } = await createFixture();

  const first = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "12.500",
    idempotencyKey: `reading-${randomUUID()}`,
    notes: null,
  });

  assert.equal(first.kind, "success");
  if (first.kind !== "success") return;
  fixture.readings.add(first.readingId);
  assert.equal(first.previousReading, "0.000");
  assert.equal(first.consumption, "12.500");
  assert.equal(first.unusualConsumptionFlag, false);
  assert.match(first.invoiceNumber, /^OLO-INV-\d{6,}$/u);
  assert.equal(first.totalAmount, "625.00");

  const duplicate = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "13.000",
    idempotencyKey: `duplicate-${randomUUID()}`,
    notes: null,
  });
  assert.deepEqual(duplicate, { kind: "duplicate-reading" });

  const [storedReading] = await db
    .select({ readingAt: meterReadings.readingAt })
    .from(meterReadings)
    .where(eq(meterReadings.id, first.readingId))
    .limit(1);
  assert.ok(storedReading);
  const monthWindow = getNairobiMonthWindow(storedReading.readingAt);
  const candidateTimestamp =
    storedReading.readingAt.getTime() + 1_000 < monthWindow.end.getTime()
      ? new Date(storedReading.readingAt.getTime() + 1_000)
      : new Date(storedReading.readingAt.getTime() - 1_000);
  assert.ok(isWithinNairobiMonth(candidateTimestamp, monthWindow));
  await assert.rejects(
    db.insert(meterReadings).values({
      meterAssignmentId: assignmentId,
      readingAt: candidateTimestamp,
      previousReading: "0.000",
      currentReading: "12.500",
      consumption: "12.500",
      submittedBy: [...fixture.users][0],
      idempotencyKey: `direct-duplicate-${randomUUID()}`,
      unusualConsumptionFlag: false,
      notes: null,
    }),
    (error: unknown) =>
      hasPostgresConstraint(
        error,
        "23505",
        "meter_readings_assignment_month_unique",
      ),
  );
});

test("accepted readings apply meter-assignment credit to their invoice", async () => {
  assertLocalDatabase();
  const { token, assignmentId, accountId, customerEmail } = await createFixture();
  fixture.emails.add(customerEmail);

  const paymentId = randomUUID();
  fixture.payments.add(paymentId);
  await db.insert(customerMeterPayments).values({
    id: paymentId,
    receiptNumber: `TEST-${randomUUID().slice(0, 12)}`,
    idempotencyKey: randomUUID(),
    customerMeterAccountId: accountId,
    amount: "1000.00",
    paymentMethod: "cash",
    status: "COMPLETED",
    paidAt: new Date(),
  });
  await db.insert(customerAccountCreditEntries).values({
    customerMeterAccountId: accountId,
    creditScope: "METER_ASSIGNMENT",
    meterAssignmentId: assignmentId,
    entryType: "PAYMENT_CREDIT",
    amount: "1000.00",
    paymentId,
    idempotencyKey: `reading-credit-fixture:${paymentId}`,
  });

  const submitted = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "12.500",
    idempotencyKey: `reading-with-credit-${randomUUID()}`,
    notes: null,
  });
  assert.equal(submitted.kind, "success");
  if (submitted.kind !== "success") return;
  fixture.readings.add(submitted.readingId);

  const [invoice] = await db
    .select({
      status: customerMeterBillings.status,
      totalAmount: customerMeterBillings.totalAmount,
    })
    .from(customerMeterBillings)
    .where(eq(customerMeterBillings.id, submitted.invoiceId))
    .limit(1);
  const [allocation] = await db
    .select({
      entryType: customerAccountCreditEntries.entryType,
      creditScope: customerAccountCreditEntries.creditScope,
      amount: customerAccountCreditEntries.amount,
      meterAssignmentId: customerAccountCreditEntries.meterAssignmentId,
      meterReadingId: customerAccountCreditEntries.meterReadingId,
      billingId: customerAccountCreditEntries.billingId,
    })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.billingId, submitted.invoiceId))
    .limit(1);

  assert.deepEqual(invoice, { status: "PAID", totalAmount: "625.00" });
  assert.deepEqual(allocation, {
    entryType: "ALLOCATION",
    creditScope: "METER_ASSIGNMENT",
    amount: "-625.00",
    meterAssignmentId: assignmentId,
    meterReadingId: submitted.readingId,
    billingId: submitted.invoiceId,
  });
});

test("admin corrections preserve invoices and carry signed balance adjustments with notices", async () => {
  assertLocalDatabase();
  const { token, assignmentId } = await createFixture();
  const [customer] = await db
    .select({ email: customers.email })
    .from(customers)
    .where(inArray(customers.id, [...fixture.customers]))
    .limit(1);
  assert.ok(customer);
  assert.ok(customer.email);
  fixture.emails.add(customer.email);

  const submitted = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "12.500",
    idempotencyKey: `correction-source-${randomUUID()}`,
    notes: null,
  });
  assert.equal(submitted.kind, "success");
  if (submitted.kind !== "success") return;
  fixture.readings.add(submitted.readingId);

  const idempotencyKey = `reading-correction-${randomUUID()}`;
  const corrected = await correctMeterReading(token, submitted.readingId, {
    currentReading: "11.500",
    reason: "Verified against a meter photograph",
    idempotencyKey,
  });
  assert.equal(corrected.kind, "success");
  if (corrected.kind !== "success") return;
  assert.equal(corrected.balanceAdjustment, "-50.00");
  assert.equal(corrected.accountBalance, "575.00");
  assert.equal(corrected.currentReading, "11.500");
  assert.equal(corrected.consumption, "11.500");
  assert.equal(corrected.emailQueued, true);

  const [reading] = await db
    .select({
      currentReading: meterReadings.currentReading,
      consumption: meterReadings.consumption,
    })
    .from(meterReadings)
    .where(eq(meterReadings.id, submitted.readingId))
    .limit(1);
  const [invoice] = await db
    .select({ totalAmount: customerMeterBillings.totalAmount })
    .from(customerMeterBillings)
    .where(eq(customerMeterBillings.id, submitted.invoiceId))
    .limit(1);
  const [creditEntry] = await db
    .select({
      entryType: customerAccountCreditEntries.entryType,
      amount: customerAccountCreditEntries.amount,
    })
    .from(customerAccountCreditEntries)
    .where(eq(customerAccountCreditEntries.meterReadingId, submitted.readingId))
    .limit(1);
  const [notification] = await db
    .select({ message: customerNotifications.message })
    .from(customerNotifications)
    .where(eq(customerNotifications.meterReadingId, submitted.readingId))
    .limit(1);
  const [queuedEmail] = await db
    .select({ status: emailOutbox.status })
    .from(emailOutbox)
    .where(eq(emailOutbox.recipientEmail, customer.email))
    .limit(1);

  assert.deepEqual(reading, {
    currentReading: "11.500",
    consumption: "11.500",
  });
  assert.equal(invoice?.totalAmount, "625.00");
  assert.deepEqual(creditEntry, {
    entryType: "METER_READING_ADJUSTMENT",
    amount: "50.00",
  });
  assert.match(notification?.message ?? "", /a credit of KES 50\.00/u);
  assert.equal(queuedEmail?.status, "queued");

  const duplicate = await correctMeterReading(token, submitted.readingId, {
    currentReading: "11.500",
    reason: "Verified against a meter photograph",
    idempotencyKey,
  });
  assert.deepEqual(duplicate, { kind: "duplicate-correction" });
});

test("superadmins can correct accepted readings", async (context) => {
  assertLocalDatabase();
  const [superadmin] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(users.id, userRoles.userId))
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(
      and(
        eq(roles.roleKey, "superadmin"),
        eq(users.accountType, "staff"),
        eq(users.status, "active"),
        isNotNull(users.emailVerifiedAt),
      ),
    )
    .limit(1);
  if (!superadmin) {
    context.skip("No active verified Superadmin exists in the local test database.");
    return;
  }
  const { token, assignmentId } = await createFixture(
    "superadmin",
    superadmin.id,
  );
  const submitted = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "12.500",
    idempotencyKey: `superadmin-reading-${randomUUID()}`,
    notes: null,
  });
  assert.equal(submitted.kind, "success");
  if (submitted.kind !== "success") return;
  fixture.readings.add(submitted.readingId);

  const corrected = await correctMeterReading(token, submitted.readingId, {
    currentReading: "11.500",
    reason: "Verified against a meter photograph",
    idempotencyKey: `superadmin-correction-${randomUUID()}`,
  });

  assert.equal(corrected.kind, "success");
  if (corrected.kind === "success") {
    assert.equal(corrected.currentReading, "11.500");
  }
});

test("meter readers can submit readings but cannot correct them", async () => {
  assertLocalDatabase();
  const { token, assignmentId } = await createFixture("meter_reader");
  const submitted = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "12.500",
    idempotencyKey: `meter-reader-reading-${randomUUID()}`,
    notes: null,
  });
  assert.equal(submitted.kind, "success");
  if (submitted.kind !== "success") return;
  fixture.readings.add(submitted.readingId);

  const correction = await correctMeterReading(token, submitted.readingId, {
    currentReading: "11.500",
    reason: "A meter photograph was reviewed",
    idempotencyKey: `meter-reader-correction-${randomUUID()}`,
  });

  assert.deepEqual(correction, { kind: "forbidden" });
});

test("billing officers can submit readings but cannot correct them", async () => {
  assertLocalDatabase();
  const { token, assignmentId } = await createFixture("billing_officer");
  const submitted = await submitMeterReading(token, {
    meterAssignmentId: assignmentId,
    currentReading: "12.500",
    idempotencyKey: `billing-officer-reading-${randomUUID()}`,
    notes: null,
  });
  assert.equal(submitted.kind, "success");
  if (submitted.kind !== "success") return;
  fixture.readings.add(submitted.readingId);

  const correction = await correctMeterReading(token, submitted.readingId, {
    currentReading: "11.500",
    reason: "A meter photograph was reviewed",
    idempotencyKey: `billing-officer-correction-${randomUUID()}`,
  });

  assert.deepEqual(correction, { kind: "forbidden" });
});
