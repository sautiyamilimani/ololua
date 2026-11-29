import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  TableRowDetailsDialog,
  type TableRowDetail,
} from "@/components/tables/table-row-details-dialog";
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
import { getActiveSession } from "@/lib/auth/session";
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

function formatPaidAt(value: Date): string {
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
      return "bg-emerald-50 text-emerald-800";
    case "PENDING":
      return "bg-amber-50 text-amber-900";
    case "FAILED":
      return "bg-rose-50 text-rose-800";
    case "REVERSED":
      return "bg-slate-100 text-slate-700";
    default:
      throw new Error("A payment history record has an unknown status.");
  }
}

function PaymentStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${getPaymentStatusClasses(status)}`}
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

function PaymentCard({ payment }: { payment: PaymentHistoryItem }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <header className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-all font-mono text-sm font-semibold text-slate-950">
          {payment.receiptNumber}
        </h2>
        <PaymentStatusBadge status={payment.status} />
      </header>

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-base font-semibold leading-snug text-slate-950">
            {payment.customerName}
          </p>
          <p className="mt-1 text-xs text-slate-500">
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

      <dl className="mt-3 flex items-baseline justify-between gap-4 border-t border-slate-100 pt-3">
        <div>
          <dt className="text-xs font-medium text-slate-500">Amount</dt>
          <dd className="mt-1 text-base font-extrabold tabular-nums text-teal-900">
            {formatKes(payment.amount)}
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-xs font-medium text-slate-500">Method</dt>
          <dd className="mt-1 text-sm font-medium text-slate-900">
            {formatPaymentMethod(payment.paymentMethod)}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs text-slate-500">
        Paid {formatPaidAt(payment.paidAt)}
      </p>
    </article>
  );
}

function PaymentPagination({
  currentPage,
  status,
  totalPages,
}: {
  currentPage: number;
  status: PaymentStatusFilter;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;
  const pageHref = (page: number) => {
    const query = new URLSearchParams({ page: String(page) });
    if (status !== "all") query.set("status", status);
    return `/dashboard/billings?${query.toString()}`;
  };

  return (
    <nav
      aria-label="Payment history pagination"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-slate-600">
        Page {currentPage} of {totalPages}
      </p>
      <div className="flex items-center gap-2">
        {currentPage > 1 ? (
          <Link
            aria-label="Previous payment history page"
            className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            href={pageHref(currentPage - 1)}
            rel="prev"
          >
            Previous
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-400"
          >
            Previous
          </span>
        )}
        {currentPage < totalPages ? (
          <Link
            aria-label="Next payment history page"
            className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            href={pageHref(currentPage + 1)}
            rel="next"
          >
            Next
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-400"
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
  const scope = {
    customerIds,
    status: statusFilter === "all" ? undefined : statusFilter,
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
      : statusFilter !== "all"
        ? "No payments match the selected status."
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

      <p className="text-sm text-slate-600">
        {isCustomer
          ? "Read-only payment history for your linked service accounts."
          : "Read-only payment history across customer service accounts."}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm font-semibold text-slate-800">
          {totalPayments === 1 ? "1 payment" : `${totalPayments} payments`}
        </p>
        {totalPayments > 0 && (
          <p className="text-xs text-slate-500">
            Showing {firstResult}-{lastResult} of {totalPayments}
          </p>
        )}
        <div className="lg:hidden">
          <TableHeaderFilter
            currentValue={statusFilter}
            label="Status"
            options={PAYMENT_STATUS_FILTERS}
            pathname="/dashboard/billings"
            query={{}}
            queryKey="status"
          />
        </div>
      </div>

      {totalPayments === 0 && (
        <p
          className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600"
          role="status"
        >
          {emptyMessage}
        </p>
      )}

      <div className="space-y-3 lg:hidden">
        {payments.map((payment) => (
          <PaymentCard key={payment.id} payment={payment} />
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Payment history</caption>
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <th className="px-4 py-3">Receipt</th>
              <th className="px-4 py-3">Customer / account</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Paid at</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">
                <div className="flex items-center justify-between gap-1">
                  <span>Status</span>
                  <TableHeaderFilter
                    currentValue={statusFilter}
                    label="Status"
                    options={PAYMENT_STATUS_FILTERS}
                    pathname="/dashboard/billings"
                    query={{}}
                    queryKey="status"
                  />
                </div>
              </th>
              <th className="px-4 py-3 text-center">Details</th>
            </tr>
          </thead>
          {payments.length > 0 && (
            <tbody className="divide-y divide-slate-100">
              {payments.map((payment) => (
                <tr
                  className="transition-colors hover:bg-slate-50/70"
                  key={payment.id}
                >
                  <td className="px-4 py-4 align-top">
                    <p className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">
                      {payment.receiptNumber}
                    </p>
                  </td>
                  <td className="px-4 py-4 align-top">
                    <p className="font-semibold text-slate-900">
                      {payment.customerName}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {payment.customerNumber} · {payment.accountNumber}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 align-top text-sm text-slate-700">
                    {formatPaymentMethod(payment.paymentMethod)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 align-top text-sm text-slate-700">
                    {formatPaidAt(payment.paidAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-right align-top font-semibold tabular-nums text-slate-900">
                    {formatKes(payment.amount)}
                  </td>
                  <td className="px-4 py-4 align-top">
                    <PaymentStatusBadge status={payment.status} />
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
        status={statusFilter}
        totalPages={totalPages}
      />
    </section>
  );
}
