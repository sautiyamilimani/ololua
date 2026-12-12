import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { StkPaymentStatusControl } from "@/components/payments/stk-payment-status-control";
import {
  TableRowDetailsDialog,
  type TableRowDetail,
} from "@/components/tables/table-row-details-dialog";
import { MaterialIcon } from "@/components/ui/material-icon";
import { getActiveSession } from "@/lib/auth/session";
import { userHasPermission } from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { customerUserAccess, customers } from "@/lib/db/schema";
import {
  countPaymentHistory,
  listPaymentHistory,
  PAYMENT_HISTORY_PAGE_SIZE,
  type PaymentHistoryItem,
  type PaymentHistoryStatus,
} from "@/lib/payments/history-query";

type PaymentsPageProps = {
  searchParams: Promise<{
    q?: string | string[];
    page?: string | string[];
    status?: string | string[];
  }>;
};

type PaymentStatusFilter = "all" | PaymentHistoryStatus;
const PAYMENT_STATUS_FILTERS: readonly {
  value: PaymentStatusFilter;
  label: string;
}[] = [
  { value: "all", label: "All statuses" },
  { value: "PENDING", label: "Pending" },
  { value: "COMPLETED", label: "Completed" },
  { value: "FAILED", label: "Failed" },
  { value: "REVERSED", label: "Reversed" },
];

export const instant = false;

export const metadata: Metadata = {
  title: "Payments | Ololua Water Services",
  description: "Read-only history of recorded customer payments.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function parsePageNumber(value: string | string[] | undefined): number {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/u.test(value)
  ) {
    return 1;
  }

  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

function parsePaymentStatus(
  value: string | string[] | undefined,
): PaymentStatusFilter {
  return value === "PENDING" ||
    value === "COMPLETED" ||
    value === "FAILED" ||
    value === "REVERSED"
    ? value
    : "all";
}

function formatKes(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error("A payment history amount could not be formatted.");
  }

  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatPaidAt(value: Date | null): string {
  if (!value) return "Not paid yet";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(value);
}

function formatPaymentMethod(value: string): string {
  switch (value) {
    case "cash":
      return "Cash";
    case "mpesa":
      return "M-Pesa";
    case "bank":
      return "Bank";
    case "other":
      return "Other";
    default:
      throw new Error("A payment history record has an unknown method.");
  }
}

function getPaymentStatusClasses(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "bg-[var(--ok-bg)] text-[var(--ok)]";
    case "PENDING":
      return "bg-[var(--warn-bg)] text-[var(--warn)]";
    case "FAILED":
      return "bg-[var(--err-bg)] text-[var(--err)]";
    case "REVERSED":
      return "bg-[var(--surface-container-high)] text-[var(--muted)]";
    default:
      throw new Error("A payment history record has an unknown status.");
  }
}

function PaymentStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex min-h-7 shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${getPaymentStatusClasses(status)}`}
    >
      {status}
    </span>
  );
}

function getPaymentDetails(payment: PaymentHistoryItem): TableRowDetail[] {
  return [
    { label: "Receipt number", value: payment.receiptNumber },
    { label: "Customer", value: payment.customerName },
    { label: "Customer number", value: payment.customerNumber },
    { label: "Service account", value: payment.accountNumber },
    {
      label: "Payment method",
      value: formatPaymentMethod(payment.paymentMethod),
    },
    { label: "Amount", value: formatKes(payment.amount) },
    { label: "Status", value: payment.status },
    { label: "Paid at", value: formatPaidAt(payment.paidAt) },
    {
      label: "External reference",
      value: payment.externalReference ?? "Not provided",
    },
  ];
}

function canRecheckStkStatus(
  payment: PaymentHistoryItem,
  hasPermission: boolean,
): payment is PaymentHistoryItem & { requestedBillingId: string } {
  return (
    hasPermission &&
    payment.status === "PENDING" &&
    payment.paymentMethod === "mpesa" &&
    payment.requestedBillingId !== null
  );
}

function PaymentCard({
  payment,
  canCheckPaymentStatus,
}: {
  payment: PaymentHistoryItem;
  canCheckPaymentStatus: boolean;
}) {
  return (
    <article className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)]">
      <header className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-all font-mono text-sm font-bold text-[var(--ink)]">
          {payment.receiptNumber}
        </h2>
        <PaymentStatusBadge status={payment.status} />
      </header>

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-base font-bold leading-snug text-[var(--ink)]">
            {payment.customerName}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Account {payment.accountNumber}
          </p>
        </div>
        <TableRowDetailsDialog
          closeOnViewportChange
          details={getPaymentDetails(payment)}
          rowLayout="space-between"
          title={`Payment ${payment.receiptNumber}`}
          triggerLabel={`View details for receipt ${payment.receiptNumber}`}
        />
      </div>

      <dl className="mt-3 flex items-baseline justify-between gap-4 rounded-2xl bg-[var(--surface-container)] p-3">
        <div>
          <dt className="text-xs font-medium text-[var(--muted)]">Amount</dt>
          <dd className="mt-1 text-base font-extrabold tabular-nums text-[var(--blue)]">
            {formatKes(payment.amount)}
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-xs font-medium text-[var(--muted)]">Method</dt>
          <dd className="mt-1 text-sm font-bold text-[var(--ink)]">
            {formatPaymentMethod(payment.paymentMethod)}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs text-[var(--muted)]">
        {payment.paidAt
          ? `Paid ${formatPaidAt(payment.paidAt)}`
          : "Not paid yet"}
      </p>
      {canRecheckStkStatus(payment, canCheckPaymentStatus) && (
        <div className="mt-3 border-t border-[var(--line)] pt-3">
          <StkPaymentStatusControl
            canBeQueried={payment.canQueryStkStatus}
            paymentId={payment.id}
            receiptNumber={payment.receiptNumber}
            requestedBillingId={payment.requestedBillingId}
          />
        </div>
      )}
    </article>
  );
}

function PaymentPagination({
  currentPage,
  status,
  searchTerm,
  totalPages,
}: {
  currentPage: number;
  status: PaymentStatusFilter;
  searchTerm: string;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;
  const pageHref = (page: number) => {
    const query = new URLSearchParams({ page: String(page) });
    if (status !== "all") query.set("status", status);
    if (searchTerm) query.set("q", searchTerm);
    return `/dashboard/billings?${query.toString()}`;
  };

  return (
    <nav
      aria-label="Payment history pagination"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-[var(--muted)]">
        Page {currentPage} of {totalPages}
      </p>
      <div className="flex items-center gap-2">
        {currentPage > 1 ? (
          <Link
            aria-label="Previous payment history page"
            className="inline-flex min-h-10 items-center rounded-full bg-[var(--surface-container)] px-4 text-sm font-bold text-[var(--ink)] hover:bg-[var(--surface-container-high)]"
            href={pageHref(currentPage - 1)}
            rel="prev"
          >
            Previous
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-10 items-center rounded-full bg-[var(--surface-container)] px-4 text-sm font-bold text-[var(--muted)]"
          >
            Previous
          </span>
        )}
        {currentPage < totalPages ? (
          <Link
            aria-label="Next payment history page"
            className="inline-flex min-h-10 items-center rounded-full bg-[var(--surface-container)] px-4 text-sm font-bold text-[var(--ink)] hover:bg-[var(--surface-container-high)]"
            href={pageHref(currentPage + 1)}
            rel="next"
          >
            Next
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-10 items-center rounded-full bg-[var(--surface-container)] px-4 text-sm font-bold text-[var(--muted)]"
          >
            Next
          </span>
        )}
      </div>
    </nav>
  );
}

export default async function PaymentsPage({
  searchParams,
}: PaymentsPageProps) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");

  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  const isCustomer = session.user.accountType === "customer";
  const canCheckPaymentStatus =
    !isCustomer &&
    (await userHasPermission(session.user.id, "payments.record"));
  if (!isCustomer && !session.canManageStaffAccounts) {
    return (
      <section className="app-card p-6">
        <h1 className="text-xl font-semibold text-slate-950">Payments</h1>
        <p className="mt-2 text-sm text-slate-600">
          You do not have access to view payment history.
        </p>
      </section>
    );
  }

  let customerIds: string[] | undefined;
  if (isCustomer) {
    const linkedCustomers = await db
      .select({ id: customers.id })
      .from(customerUserAccess)
      .innerJoin(customers, eq(customerUserAccess.customerId, customers.id))
      .where(
        and(
          eq(customerUserAccess.userId, session.user.id),
          isNull(customerUserAccess.revokedAt),
          eq(customers.isTrashed, false),
        ),
      )
      .orderBy(customers.customerNumber);
    customerIds = linkedCustomers.map((customer) => customer.id);
  }

  const params = await searchParams;
  const statusFilter = parsePaymentStatus(params.status);
  const searchTerm =
    typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const scope = {
    customerIds,
    status: statusFilter === "all" ? undefined : statusFilter,
    search: searchTerm || undefined,
  };
  const totalPayments = await countPaymentHistory(scope);
  const totalPages = Math.max(
    1,
    Math.ceil(totalPayments / PAYMENT_HISTORY_PAGE_SIZE),
  );
  const requestedPage = parsePageNumber(params.page);
  const currentPage = Math.min(requestedPage, totalPages);
  const payments = await listPaymentHistory({ ...scope, page: currentPage });
  const firstResult =
    totalPayments === 0
      ? 0
      : (currentPage - 1) * PAYMENT_HISTORY_PAGE_SIZE + 1;
  const lastResult = Math.min(
    currentPage * PAYMENT_HISTORY_PAGE_SIZE,
    totalPayments,
  );

  const emptyMessage =
    isCustomer && customerIds?.length === 0
      ? "No customer record is linked to this login."
      : searchTerm || statusFilter !== "all"
        ? "No payments match the current search and filters."
        : isCustomer
          ? "No payments are recorded for your linked service accounts."
          : "No payments have been recorded yet.";

  return (
    <section className="mx-auto w-full max-w-7xl space-y-5">
      <div className="hidden lg:block">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)]">
          Payments
        </h1>
      </div>

      <p className="text-sm text-[var(--muted)]">
        {isCustomer
          ? "Read-only payment history for your linked service accounts."
          : "Read-only payment history across customer service accounts."}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm font-semibold text-[var(--muted)]">
          {totalPayments === 1 ? "1 payment" : `${totalPayments} payments`}
        </p>
        {totalPayments > 0 && (
          <p className="text-xs text-[var(--muted)]">
            Showing {firstResult}-{lastResult} of {totalPayments}
          </p>
        )}
      </div>

      <form
        action="/dashboard/billings"
        className="relative rounded-[18px] bg-[var(--surface-container-low)] p-3 shadow-[var(--shadow-soft)]"
        method="get"
        role="search"
      >
        <label className="sr-only" htmlFor="payment-search">
          Search payments by receipt, customer, account, or reference
        </label>
        <MaterialIcon
          className="pointer-events-none absolute left-7 top-1/2 -translate-y-1/2 text-[var(--muted)]"
          name="search"
          size={20}
        />
        <input
          autoComplete="off"
          className="m3-search-input min-h-11 w-full py-2.5 pl-12 pr-24 text-base outline-none placeholder:text-[var(--muted)] sm:text-sm"
          defaultValue={searchTerm}
          id="payment-search"
          maxLength={100}
          name="q"
          placeholder="Search receipt, customer, account, or reference"
          type="search"
        />
        {statusFilter !== "all" && (
          <input name="status" type="hidden" value={statusFilter} />
        )}
        <button
          aria-label="Search payments"
          className="absolute right-5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-[#c5e7ff] text-[#001e2c]"
          type="submit"
        >
          <MaterialIcon name="search" size={18} />
        </button>
      </form>

      <div aria-label="Filter payments by status" className="m3-filter-chip-row flex flex-wrap gap-2">
        {PAYMENT_STATUS_FILTERS.map((filter) => {
          const query = new URLSearchParams();
          if (searchTerm) query.set("q", searchTerm);
          if (filter.value !== "all") query.set("status", filter.value);
          const serialized = query.toString();
          return (
            <Link
              aria-current={statusFilter === filter.value ? "page" : undefined}
              className={`m3-filter-chip inline-flex min-h-9 items-center px-4 text-sm font-semibold transition hover:bg-[var(--surface-container-high)] ${
                statusFilter === filter.value
                  ? "bg-[#c5e7ff] text-[#001e2c]"
                  : "text-[var(--ink)]"
              }`}
              href={`/dashboard/billings${serialized ? `?${serialized}` : ""}`}
              key={filter.value}
            >
              {filter.label}
            </Link>
          );
        })}
      </div>

      {totalPayments === 0 && (
        <p
          className="rounded-xl bg-[var(--surface-container)] p-6 text-center text-sm text-[var(--muted)]"
          role="status"
        >
          {emptyMessage}
        </p>
      )}

      <div className="space-y-3 lg:hidden">
        {payments.map((payment) => (
          <PaymentCard
            canCheckPaymentStatus={canCheckPaymentStatus}
            key={payment.id}
            payment={payment}
          />
        ))}
      </div>

      <div className="m3-table-wrap hidden rounded-[18px] lg:block">
        <table className="m3-table text-left">
          <caption className="sr-only">Payment history</caption>
          <thead>
            <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
              <th className="px-4 py-3">Receipt</th>
              <th className="px-4 py-3">Customer / account</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Paid at</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">
                Status
              </th>
              <th className="px-4 py-3 text-center">Details</th>
            </tr>
          </thead>
          {payments.length > 0 && (
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.id}>
                  <td className="px-4 py-4 align-top">
                    <p className="whitespace-nowrap font-mono text-xs font-bold text-[var(--ink)]">
                      {payment.receiptNumber}
                    </p>
                  </td>
                  <td className="px-4 py-4 align-top">
                    <p className="font-bold text-[var(--ink)]">
                      {payment.customerName}
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {payment.customerNumber} · {payment.accountNumber}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 align-top text-sm text-[var(--ink)]">
                    {formatPaymentMethod(payment.paymentMethod)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 align-top text-sm text-[var(--ink)]">
                    {formatPaidAt(payment.paidAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-right align-top font-bold tabular-nums text-[var(--ink)]">
                    {formatKes(payment.amount)}
                  </td>
                  <td className="px-4 py-4 align-top">
                    <PaymentStatusBadge status={payment.status} />
                    {canRecheckStkStatus(payment, canCheckPaymentStatus) && (
                      <div className="mt-2">
                        <StkPaymentStatusControl
                          canBeQueried={payment.canQueryStkStatus}
                          paymentId={payment.id}
                          receiptNumber={payment.receiptNumber}
                          requestedBillingId={payment.requestedBillingId}
                        />
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-4 text-center align-top">
                    <TableRowDetailsDialog
                      closeOnViewportChange
                      details={getPaymentDetails(payment)}
                      rowLayout="space-between"
                      title={`Payment ${payment.receiptNumber}`}
                      triggerLabel={`View details for receipt ${payment.receiptNumber}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>

      <PaymentPagination
        currentPage={currentPage}
        searchTerm={searchTerm}
        status={statusFilter}
        totalPages={totalPages}
      />
    </section>
  );
}
