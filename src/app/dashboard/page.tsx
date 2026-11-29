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
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Notices about your water service and account.
          </p>
          {activeCustomerIds.length > 0 ? (
            <Link
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-800 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
              href="/dashboard/my-customer-account"
            >
              View my water services
            </Link>
          ) : (
            <p className="mt-4 text-sm text-slate-600">
              No customer record is linked to this login yet.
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
            <span className="text-xs font-semibold text-[var(--muted)]">
              {notices.length} recent {notices.length === 1 ? "notice" : "notices"}
            </span>
          </div>
          {notices.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-[var(--line)] bg-[var(--tint)]/40 p-4 text-sm text-[var(--muted)]">
              No account notices yet.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {notices.map((notice) => (
                <li
                  className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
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

  return (
    <section aria-labelledby="dashboard-title" className="app-card p-5 sm:p-7">
      <h1
        className="sr-only text-2xl font-extrabold lg:not-sr-only"
        id="dashboard-title"
      >
        Dashboard
      </h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your dashboard is ready for future modules.
      </p>
    </section>
  );
}
