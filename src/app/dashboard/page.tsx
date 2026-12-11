import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import {
  customerNotifications,
  customerUserAccess,
  customers,
} from "@/lib/db/schema";
import { getActiveSession } from "@/lib/auth/session";
import { getDashboardShellNavigation } from "@/lib/auth/dashboard-navigation";
import { AdminDashboardOverview } from "@/components/dashboard/admin-dashboard-overview";
import { MaterialIcon, type MaterialIconName } from "@/components/ui/material-icon";
import { getAdminDashboardSummary } from "@/lib/dashboard/overview";
import { listInvoiceRegister } from "@/lib/meter-billings/query";
import { listMeterReadings } from "@/lib/meter-readings/query";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";

export const metadata: Metadata = {
  title: "Dashboard | Ololua Water Services",
};

export const instant = false;

function formatNairobiDateTime(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(value);
}

export default async function DashboardPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");
  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  if (session.user.accountType === "customer") {
    const linkedCustomers = await db
      .select({ customerId: customerUserAccess.customerId })
      .from(customerUserAccess)
      .innerJoin(customers, eq(customerUserAccess.customerId, customers.id))
      .where(
        and(
          eq(customerUserAccess.userId, session.user.id),
          isNull(customerUserAccess.revokedAt),
          eq(customers.isTrashed, false),
        ),
      );
    const activeCustomerIds = linkedCustomers.map((link) => link.customerId);
    const notices =
      activeCustomerIds.length === 0
        ? []
        : await db
            .select({
              id: customerNotifications.id,
              title: customerNotifications.title,
              message: customerNotifications.message,
              createdAt: customerNotifications.createdAt,
            })
            .from(customerNotifications)
            .innerJoin(
              customerUserAccess,
              eq(
                customerNotifications.customerId,
                customerUserAccess.customerId,
              ),
            )
            .where(
              and(
                inArray(
                  customerNotifications.customerId,
                  activeCustomerIds,
                ),
                eq(customerUserAccess.userId, session.user.id),
                isNull(customerUserAccess.revokedAt),
              ),
            )
            .orderBy(desc(customerNotifications.createdAt))
            .limit(20);

    return (
      <section className="mx-auto w-full max-w-3xl space-y-4">
        <header className="app-card p-5 sm:p-7">
          <h1 className="sr-only text-2xl font-extrabold lg:not-sr-only" id="dashboard-title">
            Customer portal
          </h1>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Notices about your water service and account.
          </p>
          {activeCustomerIds.length > 0 ? (
            <Link
              className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--blue)] px-5 py-2 text-sm font-bold text-white transition hover:brightness-95"
              href="/dashboard/my-customer-account"
            >
              <MaterialIcon name="water_drop" size={18} />
              View my water services
            </Link>
          ) : (
            <p className="mt-4 rounded-xl bg-[var(--surface-container)] px-4 py-3 text-sm text-[var(--muted)]">
              No customer record is linked to this login.
            </p>
          )}
        </header>
        <section
          aria-labelledby="customer-notifications-title"
          className="app-card p-5 sm:p-7"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              className="text-lg font-extrabold text-[var(--ink)]"
              id="customer-notifications-title"
            >
              Account notices
            </h2>
            <span             className="text-xs font-semibold text-[var(--muted)]">
              {notices.length} recent {notices.length === 1 ? "notice" : "notices"}
            </span>
          </div>
          {notices.length === 0 ? (
            <p className="mt-4 rounded-xl bg-[var(--surface-container)] p-4 text-sm text-[var(--muted)]">
              No account notices.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {notices.map((notice) => (
                <li
                  className="rounded-2xl bg-[var(--surface-container)] p-4"
                  key={notice.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="font-bold text-[var(--ink)]">
                      {notice.title}
                    </h3>
                    <time
                      className="text-xs tabular-nums text-[var(--muted)]"
                      dateTime={notice.createdAt.toISOString()}
                    >
                      {formatNairobiDateTime(notice.createdAt)}
                    </time>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--muted)]">
                    {notice.message}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    );
  }

  const navigation = await getDashboardShellNavigation(session);
  const modules: {
    label: string;
    description: string;
    href: string;
    icon: MaterialIconName;
  }[] = [];

  if (navigation.canReadMeters) {
    modules.push({
      label: "Meters",
      description: "Meter inventory and assignment records",
      href: "/dashboard/meters",
      icon: "speed",
    });
  }
  if (navigation.canAccessMeterReadings) {
    modules.push({
      label: "Meter readings",
      description: "Accepted readings and issued invoices",
      href: "/dashboard/meter-readings",
      icon: "monitoring",
    });
  }
  if (navigation.canRecordPayments || navigation.canManageStaffAccounts) {
    modules.push({
      label: "Invoices",
      description: "Bills, balances, and payment actions",
      href: "/dashboard/invoices",
      icon: "receipt_long",
    });
  }
  if (navigation.bottomNavVariant === "admin") {
    modules.push({
      label: "Payments",
      description: "Recorded payment history",
      href: "/dashboard/billings",
      icon: "payments",
    });
  }
  if (navigation.canReadCustomers) {
    modules.push({
      label: "Customers",
      description: "Customer records and portal access",
      href: "/dashboard/accounts/customers",
      icon: "group",
    });
  }
  if (navigation.canManageStaffAccounts) {
    modules.push(
      {
        label: "Operators",
        description: "Staff accounts and invitations",
        href: "/dashboard/accounts/operators",
        icon: "manage_accounts",
      },
      {
        label: "Settings",
        description: "Billing and notification templates",
        href: "/dashboard/settings",
        icon: "settings",
      },
    );
  }

  const adminOverview =
    navigation.bottomNavVariant === "admin"
      ? await Promise.all([
          getAdminDashboardSummary(),
          listInvoiceRegister({ limit: 100 }),
          listMeterReadings({ limit: 5 }),
        ])
      : null;
  const openInvoices =
    adminOverview?.[1]
      .filter(
        (invoice) =>
          invoice.status === "UNPAID" ||
          invoice.status === "PARTIALLY_PAID" ||
          invoice.status === "OVERDUE",
      )
      .slice(0, 5) ?? [];

  return (
    <section aria-labelledby="dashboard-title" className="mx-auto w-full max-w-7xl space-y-5">
      <header className="px-1">
        <h1
          className="text-2xl font-bold tracking-[-0.03em] text-[var(--ink)]"
          id="dashboard-title"
        >
          Dashboard
        </h1>
      </header>
      {adminOverview && (
        <AdminDashboardOverview
          invoices={openInvoices}
          readings={adminOverview[2]}
          summary={adminOverview[0]}
        />
      )}
      {navigation.bottomNavVariant === "admin" && (
        <h2 className="px-1 text-lg font-extrabold text-[var(--ink)]">
          Workspaces
        </h2>
      )}
      <div
        aria-label="Available workspaces"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {modules.map((module) => (
          <Link
            className="group app-card flex min-h-28 items-center gap-4 p-5 transition hover:bg-[var(--surface-container-low)] hover:shadow-[0_8px_24px_rgba(16,35,46,.08)]"
            href={module.href}
            key={module.href}
          >
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#c5e7ff] text-[#001e2c]">
              <MaterialIcon name={module.icon} size={24} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-[var(--ink)]">
                {module.label}
              </span>
              <span className="mt-1 block text-sm leading-5 text-[var(--muted)]">
                {module.description}
              </span>
            </span>
            <MaterialIcon
              className="text-[var(--muted)] transition-transform group-hover:translate-x-1"
              name="arrow_forward"
              size={18}
            />
          </Link>
        ))}
        {modules.length === 0 && (
          <p className="rounded-2xl bg-[var(--surface-container)] p-5 text-sm text-[var(--muted)]">
            No workspaces are available for this account.
          </p>
        )}
      </div>
    </section>
  );
}
