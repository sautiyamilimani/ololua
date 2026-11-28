import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, test } from "node:test";
import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerMeterAccounts,
  customerMeterBillings,
  customers,
  meterAssignments,
  meterReadings,
  meters,
  roles,
  serviceVariants,
  sessions,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getSessionPolicy } from "@/lib/auth/policy";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/auth/token";
import { eq } from "drizzle-orm";
import { submitMeterReading } from "./management";
import { listMeterReadings, listSubmittableAssignments } from "./query";

const fixture = {
  users: new Set<string>(),
  customers: new Set<string>(),
  accounts: new Set<string>(),
  meters: new Set<string>(),
  assignments: new Set<string>(),
  readings: new Set<string>(),
};

function assertLocalDatabase(): void {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl);
  const hostname = new URL(databaseUrl).hostname.toLowerCase();
  assert.ok(["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname));
}

afterEach(async () => {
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
  for (const set of Object.values(fixture)) set.clear();
});

test("query helpers list readings with invoices and track latest baseline per active assignment", async () => {
  assertLocalDatabase();
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.roleKey, "admin")).limit(1);
  const [variant] = await db.select({ id: serviceVariants.id }).from(serviceVariants).where(eq(serviceVariants.status, "ACTIVE")).limit(1);
  assert.ok(role && variant);

  const now = new Date();
  const userId = randomUUID();
  const token = createOpaqueToken();
  fixture.users.add(userId);
  await db.insert(users).values({
    id: userId,
    fullName: "Reading Query Tester",
    email: `reading-query-${userId}@example.test`,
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
  const secondCustomerId = randomUUID();
  fixture.customers.add(customerId);
  fixture.customers.add(secondCustomerId);
  await db.insert(customers).values([
    {
      id: customerId,
      customerNumber: `QTEST-${randomUUID().slice(0, 8)}`,
      customerType: "individual",
      fullName: "Query Test Customer",
      phone: "0700000088",
      email: `query-${randomUUID()}@example.test`,
      status: "active",
    },
    {
      id: secondCustomerId,
      customerNumber: `QTEST-${randomUUID().slice(0, 8)}`,
      customerType: "individual",
      fullName: "Query Test Suspended Customer",
      phone: "0700000089",
      email: `query-${randomUUID()}@example.test`,
      status: "active",
    },
  ]);

  const activeAccountId = randomUUID();
  const suspendedAccountId = randomUUID();
  fixture.accounts.add(activeAccountId);
  fixture.accounts.add(suspendedAccountId);
  await db.insert(customerMeterAccounts).values([
    {
      id: activeAccountId,
      accountNumber: `QACC-${randomUUID().slice(0, 8)}`,
      customerId,
      serviceVariantId: variant.id,
      status: "ACTIVE",
    },
    {
      id: suspendedAccountId,
      accountNumber: `QACC-${randomUUID().slice(0, 8)}`,
      customerId: secondCustomerId,
      serviceVariantId: variant.id,
      status: "SUSPENDED",
    },
  ]);

  const activeMeterId = randomUUID();
  const suspendedAccountMeterId = randomUUID();
  const activeSerial = `QMETER-${randomUUID().slice(0, 8)}`;
  fixture.meters.add(activeMeterId);
  fixture.meters.add(suspendedAccountMeterId);
  await db.insert(meters).values([
    { id: activeMeterId, serialNumber: activeSerial, status: "ACTIVE" },
    { id: suspendedAccountMeterId, serialNumber: `QMETER-${randomUUID().slice(0, 8)}`, status: "ACTIVE" },
  ]);

  const activeAssignmentId = randomUUID();
  const suspendedAssignmentId = randomUUID();
  fixture.assignments.add(activeAssignmentId);
  fixture.assignments.add(suspendedAssignmentId);
  await db.insert(meterAssignments).values([
    {
      id: activeAssignmentId,
      meterId: activeMeterId,
      customerMeterAccountId: activeAccountId,
      locationDescription: "Query Test Gate",
      initialReading: "5.000",
      assignedAt: now,
      assignedBy: userId,
    },
    {
      id: suspendedAssignmentId,
      meterId: suspendedAccountMeterId,
      customerMeterAccountId: suspendedAccountId,
      initialReading: "0.000",
      assignedAt: now,
      assignedBy: userId,
    },
  ]);

  const beforeSubmit = await listSubmittableAssignments();
  const initialTarget = beforeSubmit.find((item) => item.assignmentId === activeAssignmentId);
  assert.ok(initialTarget);
  assert.equal(initialTarget.baselineReading, "5.000");
  assert.equal(initialTarget.latestReadingAt, null);
  assert.equal(
    beforeSubmit.some((item) => item.assignmentId === suspendedAssignmentId),
    false,
  );

  const submitted = await submitMeterReading(token, {
    meterAssignmentId: activeAssignmentId,
    currentReading: "10.000",
    idempotencyKey: `query-test-${randomUUID()}`,
    notes: "Query integration check",
  });
  assert.equal(submitted.kind, "success");
  if (submitted.kind !== "success") return;
  fixture.readings.add(submitted.readingId);

  const zeroSubmitted = await submitMeterReading(token, {
    meterAssignmentId: activeAssignmentId,
    currentReading: "10.000",
    idempotencyKey: `query-zero-${randomUUID()}`,
    notes: null,
  });
  assert.deepEqual(zeroSubmitted, { kind: "duplicate-reading" });

  const afterSubmit = await listSubmittableAssignments();
  const updatedTarget = afterSubmit.find((item) => item.assignmentId === activeAssignmentId);
  assert.equal(updatedTarget, undefined);

  const listed = await listMeterReadings({ search: activeSerial });
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.consumption, "5.000");
  assert.equal(listed[0]?.invoice?.invoiceNumber, submitted.invoiceNumber);

  const unusualOnly = await listMeterReadings({
    assignmentId: activeAssignmentId,
    unusualOnly: true,
  });
  assert.equal(unusualOnly.length, 0);
});
