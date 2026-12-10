import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLogs,
  customerAccountCreditEntries,
  customerMeterAccounts,
  customerMeterBillings,
  customerMeterPaymentAllocations,
  customerMeterPayments,
  meterAssignments,
  meterReadings,
  permissions,
  rolePermissions,
  roles,
  sessions,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getSessionPolicy, type SessionPolicy } from "@/lib/auth/policy";
import { hashOpaqueToken } from "@/lib/auth/token";
import type { RecordPaymentInput } from "./input";
import {
  calculateInvoiceBalance,
  getInvoiceSettlement,
  getStoredInvoiceStatus,
} from "./invoice-settlement";
import { centsToMoney, moneyToCents } from "./state";

export type RecordPaymentResult =
  | {
      kind: "success";
      paymentId: string;
      receiptNumber: string;
      paymentStatus: "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";
      paidAt: Date;
      invoiceId: string;
      allocatedAmount: string;
      unallocatedAmount: string;
      outstandingAmount: string;
      invoiceStatus: "UNPAID" | "PARTIALLY_PAID" | "PAID" | "CANCELLED";
      replayed: boolean;
      sessionPolicy: SessionPolicy;
    }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "invoice-not-found" }
  | { kind: "invoice-not-payable" }
  | { kind: "invalid-request" }
  | { kind: "duplicate-external-reference" }
  | { kind: "idempotency-key-reused" };

export type PaymentDatabaseTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function getPaymentStatus(status: string): PaymentStatus {
  if (
    status === "PENDING" ||
    status === "COMPLETED" ||
    status === "FAILED" ||
    status === "REVERSED"
  ) {
    return status;
  }
  throw new Error("A payment has an unsupported status.");
}

export async function authorizePaymentRecorder(
  transaction: PaymentDatabaseTransaction,
  sessionToken: string,
  now: Date,
) {
  const [session] = await transaction
    .select({
      id: sessions.id,
      userId: sessions.userId,
      revokedAt: sessions.revokedAt,
      idleExpiresAt: sessions.idleExpiresAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(eq(sessions.tokenHash, hashOpaqueToken(sessionToken)))
    .limit(1)
    .for("update");
  if (
    !session ||
    session.revokedAt !== null ||
    session.idleExpiresAt <= now ||
    session.expiresAt <= now
  ) return { kind: "unauthenticated" as const };

  const [actor] = await transaction
    .select({
      id: users.id,
      accountType: users.accountType,
      status: users.status,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)
    .for("update");
  if (
    !actor ||
    actor.accountType !== "staff" ||
    actor.status !== "active" ||
    actor.emailVerifiedAt === null
  ) return { kind: "unauthenticated" as const };

  const actorRoles = await transaction
    .select({
      roleKey: roles.roleKey,
      permissionKey: permissions.permissionKey,
    })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .leftJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
    .leftJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(userRoles.userId, actor.id));
  if (!actorRoles.some((row) => row.permissionKey === "payments.record")) {
    return { kind: "forbidden" as const };
  }

  const roleKeys = [...new Set(actorRoles.map((row) => row.roleKey))];
  const policy = getSessionPolicy("staff", roleKeys);
  await transaction
    .update(sessions)
    .set({
      lastActivityAt: now,
      idleExpiresAt: new Date(now.getTime() + policy.idleTimeoutMs),
      expiresAt: new Date(now.getTime() + policy.idleTimeoutMs),
    })
    .where(eq(sessions.id, session.id));

  return { kind: "authorized" as const, actorId: actor.id, policy };
}

function isMatchingPaymentRequest(
  payment: {
    amount: string;
    paymentMethod: string;
    externalReference: string | null;
    payerPhone: string | null;
    notes: string | null;
  },
  allocation: { billingId: string; allocatedAmount: string } | undefined,
  invoiceId: string,
  input: RecordPaymentInput,
): boolean {
  return (
    payment.amount === input.amount &&
    payment.paymentMethod === input.paymentMethod &&
    payment.externalReference === input.externalReference &&
    payment.payerPhone === input.payerPhone &&
    payment.notes === input.notes &&
    allocation?.billingId === invoiceId
  );
}

async function getIdempotentReplay(
  transaction: PaymentDatabaseTransaction,
  idempotencyKey: string,
  invoiceId: string,
  input: RecordPaymentInput,
  sessionPolicy: SessionPolicy,
): Promise<RecordPaymentResult | null> {
  const [payment] = await transaction
    .select({
      id: customerMeterPayments.id,
      receiptNumber: customerMeterPayments.receiptNumber,
      status: customerMeterPayments.status,
      paidAt: customerMeterPayments.paidAt,
      amount: customerMeterPayments.amount,
      paymentMethod: customerMeterPayments.paymentMethod,
      externalReference: customerMeterPayments.externalReference,
      payerPhone: customerMeterPayments.payerPhone,
      notes: customerMeterPayments.notes,
    })
    .from(customerMeterPayments)
    .where(eq(customerMeterPayments.idempotencyKey, idempotencyKey))
    .limit(1)
    .for("update");
  if (!payment) return null;

  const allocations = await transaction
    .select({
      billingId: customerMeterPaymentAllocations.billingId,
      allocatedAmount: customerMeterPaymentAllocations.allocatedAmount,
    })
    .from(customerMeterPaymentAllocations)
    .where(eq(customerMeterPaymentAllocations.paymentId, payment.id));
  const allocation = allocations.length === 1 ? allocations[0] : undefined;
  if (
    !allocation ||
    payment.paidAt === null ||
    !isMatchingPaymentRequest(payment, allocation, invoiceId, input)
  ) {
    return { kind: "idempotency-key-reused" };
  }

  const [invoice] = await transaction
    .select({
      id: customerMeterBillings.id,
      totalAmount: customerMeterBillings.totalAmount,
      status: customerMeterBillings.status,
    })
    .from(customerMeterBillings)
    .where(eq(customerMeterBillings.id, invoiceId))
    .limit(1)
    .for("update");
  if (!invoice) {
    throw new Error("An idempotent payment refers to a missing invoice.");
  }

  const settlement = await getInvoiceSettlement(transaction, invoice.id);
  const balance = calculateInvoiceBalance(invoice.totalAmount, settlement);
  const paymentAmount = moneyToCents(payment.amount);
  const allocatedAmount = moneyToCents(allocation.allocatedAmount);
  if (paymentAmount === null || allocatedAmount === null) {
    throw new Error("An idempotent payment contains an invalid amount.");
  }
  const outstandingCents =
    invoice.status === "CANCELLED" || balance.outstandingCents <= BigInt(0)
      ? BigInt(0)
      : balance.outstandingCents;

  return {
    kind: "success",
    paymentId: payment.id,
    receiptNumber: payment.receiptNumber,
    paymentStatus: getPaymentStatus(payment.status),
    paidAt: payment.paidAt,
    invoiceId,
    allocatedAmount: centsToMoney(allocatedAmount),
    unallocatedAmount: centsToMoney(paymentAmount - allocatedAmount),
    outstandingAmount: centsToMoney(outstandingCents),
    invoiceStatus:
      invoice.status === "CANCELLED"
        ? "CANCELLED"
        : getStoredInvoiceStatus(balance.outstandingCents, balance.settledCents),
    replayed: true,
    sessionPolicy,
  };
}

export async function nextPaymentReceiptNumber(
  transaction: PaymentDatabaseTransaction,
): Promise<string> {
  const sequenceResult = await transaction.execute<{ next_value: string }>(
    sql`SELECT nextval('public.customer_meter_payments_receipt_number_seq')::text AS next_value`,
  );
  const nextValue = sequenceResult.rows[0]?.next_value;
  if (!nextValue || !/^\d+$/u.test(nextValue)) {
    throw new Error("Payment receipt number sequence returned an invalid value.");
  }
  return `OLO-RCP-${nextValue.padStart(6, "0")}`;
}

export async function recordPayment(
  sessionToken: string,
  invoiceId: string,
  idempotencyKey: string,
  input: RecordPaymentInput,
): Promise<RecordPaymentResult> {
  const paymentAmount = moneyToCents(input.amount);
  if (
    !UUID_PATTERN.test(invoiceId) ||
    !UUID_PATTERN.test(idempotencyKey) ||
    paymentAmount === null ||
    paymentAmount <= BigInt(0)
  ) return { kind: "invalid-request" };

  const now = new Date();

  try {
    return await db.transaction(async (transaction) => {
      const authorization = await authorizePaymentRecorder(
        transaction,
        sessionToken,
        now,
      );
      if (authorization.kind !== "authorized") return authorization;

      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`,
      );
      const replay = await getIdempotentReplay(
        transaction,
        idempotencyKey,
        invoiceId,
        input,
        authorization.policy,
      );
      if (replay) return replay;

      const [invoice] = await transaction
        .select({
          id: customerMeterBillings.id,
          customerMeterAccountId: customerMeterBillings.customerMeterAccountId,
          meterReadingId: customerMeterBillings.meterReadingId,
          totalAmount: customerMeterBillings.totalAmount,
          status: customerMeterBillings.status,
        })
        .from(customerMeterBillings)
        .where(eq(customerMeterBillings.id, invoiceId))
        .limit(1)
        .for("update");
      if (!invoice) return { kind: "invoice-not-found" as const };
      if (invoice.status === "CANCELLED") {
        return { kind: "invoice-not-payable" as const };
      }

      const [reading] = await transaction
        .select({ meterAssignmentId: meterReadings.meterAssignmentId })
        .from(meterReadings)
        .where(eq(meterReadings.id, invoice.meterReadingId))
        .limit(1)
        .for("update");
      if (!reading) {
        throw new Error("An invoice refers to a missing meter reading.");
      }

      const [assignment] = await transaction
        .select({
          id: meterAssignments.id,
          customerMeterAccountId: meterAssignments.customerMeterAccountId,
        })
        .from(meterAssignments)
        .where(eq(meterAssignments.id, reading.meterAssignmentId))
        .limit(1)
        .for("update");
      if (!assignment) {
        throw new Error("An invoice reading refers to a missing meter assignment.");
      }
      if (assignment.customerMeterAccountId !== invoice.customerMeterAccountId) {
        throw new Error("The invoice and meter reading refer to different accounts.");
      }

      const [account] = await transaction
        .select({
          id: customerMeterAccounts.id,
          status: customerMeterAccounts.status,
        })
        .from(customerMeterAccounts)
        .where(eq(customerMeterAccounts.id, invoice.customerMeterAccountId))
        .limit(1)
        .for("update");
      if (!account) {
        throw new Error("An invoice refers to a missing service account.");
      }
      if (account.status !== "ACTIVE") {
        return { kind: "invoice-not-payable" as const };
      }

      const currentSettlement = await getInvoiceSettlement(
        transaction,
        invoice.id,
      );
      const currentBalance = calculateInvoiceBalance(
        invoice.totalAmount,
        currentSettlement,
      );
      if (currentBalance.outstandingCents <= BigInt(0)) {
        return { kind: "invoice-not-payable" as const };
      }

      const allocationCents =
        paymentAmount < currentBalance.outstandingCents
          ? paymentAmount
          : currentBalance.outstandingCents;
      const unallocatedCents = paymentAmount - allocationCents;

      const receiptNumber = await nextPaymentReceiptNumber(transaction);

      const [payment] = await transaction
        .insert(customerMeterPayments)
        .values({
          receiptNumber,
          externalReference: input.externalReference,
          idempotencyKey,
          customerMeterAccountId: account.id,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          status: "COMPLETED",
          paidAt: now,
          recordedBy: authorization.actorId,
          payerPhone: input.payerPhone,
          notes: input.notes,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: customerMeterPayments.idempotencyKey })
        .returning({ id: customerMeterPayments.id });

      if (!payment) {
        const duplicate = await getIdempotentReplay(
          transaction,
          idempotencyKey,
          invoiceId,
          input,
          authorization.policy,
        );
        return duplicate ?? { kind: "idempotency-key-reused" as const };
      }

      await transaction.insert(customerMeterPaymentAllocations).values({
        paymentId: payment.id,
        billingId: invoice.id,
        customerMeterAccountId: account.id,
        allocatedAmount: centsToMoney(allocationCents),
        createdBy: authorization.actorId,
        createdAt: now,
      });

      if (unallocatedCents > BigInt(0)) {
        await transaction.insert(customerAccountCreditEntries).values({
          customerMeterAccountId: account.id,
          creditScope: "METER_ASSIGNMENT",
          meterAssignmentId: assignment.id,
          entryType: "PAYMENT_CREDIT",
          amount: centsToMoney(unallocatedCents),
          paymentId: payment.id,
          idempotencyKey: `payment-credit:${payment.id}`,
          createdBy: authorization.actorId,
          createdAt: now,
        });
      }

      const updatedSettlement = await getInvoiceSettlement(
        transaction,
        invoice.id,
      );
      const updatedBalance = calculateInvoiceBalance(
        invoice.totalAmount,
        updatedSettlement,
      );
      const invoiceStatus = getStoredInvoiceStatus(
        updatedBalance.outstandingCents,
        updatedBalance.settledCents,
      );
      await transaction
        .update(customerMeterBillings)
        .set({ status: invoiceStatus, updatedAt: now })
        .where(eq(customerMeterBillings.id, invoice.id));

      await transaction.insert(auditLogs).values({
        actorUserId: authorization.actorId,
        action: "customer_meter_payment.record",
        entityType: "customer_meter_payment",
        entityId: payment.id,
        oldValues: null,
        newValues: {
          receiptNumber,
          invoiceId: invoice.id,
          meterAssignmentId: assignment.id,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          allocatedAmount: centsToMoney(allocationCents),
          unallocatedAmount: centsToMoney(unallocatedCents),
          outstandingAmount: centsToMoney(
            updatedBalance.outstandingCents > BigInt(0)
              ? updatedBalance.outstandingCents
              : BigInt(0),
          ),
        },
        createdAt: now,
      });

      return {
        kind: "success",
        paymentId: payment.id,
        receiptNumber,
        paymentStatus: "COMPLETED",
        paidAt: now,
        invoiceId: invoice.id,
        allocatedAmount: centsToMoney(allocationCents),
        unallocatedAmount: centsToMoney(unallocatedCents),
        outstandingAmount: centsToMoney(
          updatedBalance.outstandingCents > BigInt(0)
            ? updatedBalance.outstandingCents
            : BigInt(0),
        ),
        invoiceStatus,
        replayed: false,
        sessionPolicy: authorization.policy,
      };
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "cause" in error &&
      typeof error.cause === "object" &&
      error.cause !== null &&
      "constraint" in error.cause &&
      typeof error.cause.constraint === "string" &&
      error.cause.constraint === "customer_meter_payments_external_reference_unique"
    ) {
      return { kind: "duplicate-external-reference" };
    }
    throw error;
  }
}
