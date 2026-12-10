import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerUserAccess,
  customers,
  staffCustomerAccess,
} from "@/lib/db/schema";
import {
  CUSTOMER_READ_PERMISSION,
  METER_READ_PERMISSION,
  READINGS_SUBMIT_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";

type ActiveSessionLike = {
  canManageStaffAccounts: boolean;
  user: {
    id: string;
    accountType: string;
    fullName: string;
    email: string;
  };
};

export async function getDashboardShellNavigation(session: ActiveSessionLike) {
  const [canReadMeters, canSubmitReadings, canRecordPayments, canReadCustomers] =
    session.user.accountType === "staff"
      ? await Promise.all([
          userHasPermission(session.user.id, METER_READ_PERMISSION),
          userHasPermission(session.user.id, READINGS_SUBMIT_PERMISSION),
          userHasPermission(session.user.id, "payments.record"),
          userHasPermission(session.user.id, CUSTOMER_READ_PERMISSION),
        ])
      : [false, false, false, false];

  const personalCustomerAccess =
    session.user.accountType === "staff"
      ? (
          await db
          .select({ id: staffCustomerAccess.id })
          .from(staffCustomerAccess)
          .innerJoin(customers, eq(staffCustomerAccess.customerId, customers.id))
          .where(
            and(
              eq(staffCustomerAccess.staffUserId, session.user.id),
              isNull(staffCustomerAccess.revokedAt),
              eq(customers.isTrashed, false),
            ),
          )
          .limit(1)
        )[0]
      : session.user.accountType === "customer"
        ? (
            await db
              .select({ id: customerUserAccess.id })
              .from(customerUserAccess)
              .innerJoin(
                customers,
                eq(customerUserAccess.customerId, customers.id),
              )
              .where(
                and(
                  eq(customerUserAccess.userId, session.user.id),
                  isNull(customerUserAccess.revokedAt),
                  eq(customers.isTrashed, false),
                ),
              )
              .limit(1)
          )[0]
        : undefined;

  const bottomNavVariant: "admin" | "officer" | "customer" =
    session.user.accountType === "customer"
      ? "customer"
      : session.canManageStaffAccounts
        ? "admin"
        : "officer";

  return {
    canManageStaffAccounts: session.canManageStaffAccounts,
    canReadCustomers,
    canReadMeters,
    canAccessMeterReadings: canReadMeters || canSubmitReadings,
    canRecordPayments,
    hasPersonalCustomerAccount: personalCustomerAccess !== undefined,
    bottomNavVariant,
    fullName: session.user.fullName,
    email: session.user.email,
  };
}
