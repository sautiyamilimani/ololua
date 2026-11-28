import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { InvoiceRegisterCharts } from "@/components/meter-billings/invoice-register-charts";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
import {
  getTableAriaSort,
  TableHeaderSort,
} from "@/components/tables/table-header-sort";
import {
  TableRowDetailsDialog,
  type TableRowDetail,
} from "@/components/tables/table-row-details-dialog";
import { getActiveSession } from "@/lib/auth/session";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import {
  getInvoiceRegisterSummary,
  listInvoiceRegister,
  type InvoiceRegisterItem,
} from "@/lib/meter-billings/query";
import type {
  InvoiceDisplayStatus,
  InvoiceRegisterSortDirection,
  InvoiceRegisterSortKey,
} from "@/lib/meter-billings/state";

const MAX_SEARCH_LENGTH = 100;
type InvoiceStatusFilter = "all" | InvoiceDisplayStatus;

const INVOICE_STATUS_FILTERS: readonly {
  value: InvoiceStatusFilter;
  label: string;
}[] = [
  { value: "all", label: "All statuses" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "PARTIALLY_PAID", label: "Partially paid" },
  { value: "PAID", label: "Paid" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "CANCELLED", label: "Cancelled" },
];

export const instant = false;

export const metadata: Metadata = {
  title: "Invoices | Ololua Water Services",
  description: "Search and review customer water invoices.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function formatNairobiDate(value: string): string {
  const date = new Date(`${value}T00:00:00+03:00`);
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
  }).format(date);
}

function formatNairobiDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
  }).format(new Date(value));
}

function formatKes(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error("An invoice register amount could not be formatted.");
  }
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatCorrectionAdjustment(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error("An invoice correction adjustment could not be formatted.");
  }
  if (amount === 0) return "No correction adjustment";
  return amount > 0
    ? `+${formatKes(value)} owed`
    : `${formatKes(Math.abs(amount).toFixed(2))} credit`;
}

function getStatusClasses(status: InvoiceRegisterItem["status"]): string {
  switch (status) {
    case "PAID":
      return "bg-emerald-50 text-emerald-800";
    case "PARTIALLY_PAID":
      return "bg-amber-50 text-amber-900";
    case "OVERDUE":
      return "bg-rose-50 text-rose-800";
    case "CANCELLED":
      return "bg-slate-100 text-slate-700";
    case "UNPAID":
      return "bg-sky-50 text-sky-800";
  }
}

function InvoiceStatusBadge({
  status,
}: {
  status: InvoiceRegisterItem["status"];
}) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusClasses(status)}`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

function getInvoiceDetails(invoice: InvoiceRegisterItem): TableRowDetail[] {
  return [
    { label: "Invoice number", value: invoice.invoiceNumber },
    { label: "Customer", value: invoice.customerName },
    { label: "Customer number", value: invoice.customerNumber },
    { label: "Service account", value: invoice.accountNumber },
    { label: "Meter", value: invoice.meterSerialNumber },
    {
      label: "Billing period",
      value: `${formatNairobiDate(invoice.billingPeriodStart)} – ${formatNairobiDate(invoice.billingPeriodEnd)}`,
    },
    {
      label: "Meter readings",
      value: `${invoice.previousReading} → ${invoice.currentReading} m³ (${invoice.consumption} m³ consumed)`,
    },
    { label: "Issued", value: formatNairobiDateTime(invoice.issuedAt) },
    { label: "Due date", value: formatNairobiDate(invoice.dueDate) },
    { label: "Original invoice", value: formatKes(invoice.originalAmount) },
    {
      label: "Correction adjustment",
      value: formatCorrectionAdjustment(invoice.correctionAdjustment),
    },
    { label: "Adjusted total", value: formatKes(invoice.adjustedAmount) },
    { label: "Allocated payments", value: formatKes(invoice.allocatedAmount) },
    { label: "Outstanding", value: formatKes(invoice.outstandingAmount) },
    { label: "Status", value: invoice.status.replaceAll("_", " ") },
  ];
}

function InvoiceCard({ invoice }: { invoice: InvoiceRegisterItem }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-all font-mono text-sm font-semibold text-slate-950">
            {invoice.invoiceNumber}
          </h2>
          <p className="mt-1 break-words text-sm font-medium text-slate-800">
            {invoice.customerName}
          </p>
          <p className="mt-1 break-words text-xs text-slate-500">
            {invoice.customerNumber} · account {invoice.accountNumber} · meter{" "}
            {invoice.meterSerialNumber}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <InvoiceStatusBadge status={invoice.status} />
          <TableRowDetailsDialog
            details={getInvoiceDetails(invoice)}
            title={`Invoice ${invoice.invoiceNumber}`}
            triggerLabel={`View details for invoice ${invoice.invoiceNumber}`}
          />
        </div>
      </header>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-slate-100 pt-4 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-xs font-medium text-slate-500">Total</dt>
          <dd className="mt-1 text-sm font-semibold text-slate-900">
            {formatKes(invoice.adjustedAmount)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium text-slate-500">Outstanding</dt>
          <dd className="mt-1 text-sm font-semibold text-teal-900">
            {formatKes(invoice.outstandingAmount)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium text-slate-500">Due date</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800">
            {formatNairobiDate(invoice.dueDate)}
          </dd>
        </div>
      </dl>
    </article>
  );
}

function InvoiceTable({
  invoices,
  searchTerm,
  statusFilter,
  sort,
  direction,
}: {
  invoices: InvoiceRegisterItem[];
  searchTerm: string;
  statusFilter: InvoiceStatusFilter;
  sort?: InvoiceRegisterSortKey;
  direction: InvoiceRegisterSortDirection;
}) {
  return (
    <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm xl:block">
      <table className="w-full min-w-[980px] text-left text-sm">
        <caption className="sr-only">Recent customer water invoices</caption>
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <th
              aria-sort={getTableAriaSort("invoice", sort, direction)}
              className="px-4 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Invoice</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="invoice number"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter }}
                  sortKey="invoice"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("customer", sort, direction)}
              className="px-4 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Customer / account</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="customer"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter }}
                  sortKey="customer"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("total", sort, direction)}
              className="px-4 py-3 text-right"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="ml-auto">Total</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="total amount"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter }}
                  sortKey="total"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("outstanding", sort, direction)}
              className="px-4 py-3 text-right"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="ml-auto">Outstanding</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="outstanding amount"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter }}
                  sortKey="outstanding"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("due", sort, direction)}
              className="px-4 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Due date</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="due date"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter }}
                  sortKey="due"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("status", sort, direction)}
              className="px-4 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Status</span>
                <div className="flex items-center">
                  <TableHeaderSort
                    currentDirection={direction}
                    currentSort={sort}
                    label="status"
                    pathname="/dashboard/invoices"
                    query={{ q: searchTerm || undefined, status: statusFilter }}
                    sortKey="status"
                  />
                  <TableHeaderFilter
                    currentValue={statusFilter}
                    label="Status"
                    options={INVOICE_STATUS_FILTERS}
                    pathname="/dashboard/invoices"
                    query={{
                      q: searchTerm || undefined,
                      sort,
                      direction: sort ? direction : undefined,
                    }}
                    queryKey="status"
                  />
                </div>
              </div>
            </th>
            <th className="w-16 px-4 py-4 text-center" scope="col">Actions</th>
          </tr>
        </thead>
        {invoices.length > 0 && <tbody>
          {invoices.map((invoice) => (
            <tr
              className="border-b border-slate-100 text-slate-700 transition-colors last:border-0 hover:bg-slate-50/70"
              key={invoice.id}
            >
              <td className="px-4 py-4 align-top">
                <p className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">
                  {invoice.invoiceNumber}
                </p>
                <p className="mt-1 whitespace-nowrap text-xs text-slate-500">
                  Issued {formatNairobiDateTime(invoice.issuedAt)}
                </p>
              </td>
              <td className="max-w-56 px-4 py-4 align-top">
                <p className="break-words font-medium text-slate-900">
                  {invoice.customerName}
                </p>
                <p className="mt-1 whitespace-nowrap text-xs text-slate-500">
                  {invoice.customerNumber} · {invoice.accountNumber}
                </p>
              </td>
              <td className="whitespace-nowrap px-4 py-4 text-right align-top">
                <p className="font-semibold text-slate-900">
                  {formatKes(invoice.adjustedAmount)}
                </p>
              </td>
              <td className="whitespace-nowrap px-4 py-4 text-right align-top font-semibold text-teal-900">
                {formatKes(invoice.outstandingAmount)}
              </td>
              <td className="whitespace-nowrap px-4 py-4 align-top text-slate-700">
                {formatNairobiDate(invoice.dueDate)}
              </td>
              <td className="px-4 py-4 align-top">
                <InvoiceStatusBadge status={invoice.status} />
              </td>
              <td className="px-3 py-4 text-center align-top">
                <TableRowDetailsDialog
                  details={getInvoiceDetails(invoice)}
                  title={`Invoice ${invoice.invoiceNumber}`}
                  triggerLabel={`View details for invoice ${invoice.invoiceNumber}`}
                />
              </td>
            </tr>
          ))}
        </tbody>}
      </table>
    </div>
  );
}

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    sort?: string | string[];
    direction?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");
  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  if (!session.canManageStaffAccounts) {
    return (
      <section className="app-card p-6">
        <h1 className="text-2xl font-extrabold text-[var(--ink)]">Invoices</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          The invoice register is available to administrators only.
        </p>
      </section>
    );
  }

  const params = await searchParams;
  const searchTerm =
    typeof params.q === "string"
      ? params.q.trim().slice(0, MAX_SEARCH_LENGTH)
      : "";
  const statusFilter: InvoiceStatusFilter =
    params.status === "UNPAID" ||
    params.status === "PARTIALLY_PAID" ||
    params.status === "PAID" ||
    params.status === "OVERDUE" ||
    params.status === "CANCELLED"
      ? params.status
      : "all";
  const allowedSorts: readonly InvoiceRegisterSortKey[] = [
    "invoice",
    "customer",
    "total",
    "outstanding",
    "due",
    "status",
  ];
  const sortValue = typeof params.sort === "string" ? params.sort : undefined;
  const sort = allowedSorts.find((allowedSort) => allowedSort === sortValue);
  const direction: InvoiceRegisterSortDirection =
    params.direction === "asc" ? "asc" : "desc";
  const exportParams = new URLSearchParams();
  if (searchTerm) exportParams.set("q", searchTerm);
  if (statusFilter !== "all") exportParams.set("status", statusFilter);
  if (sort) {
    exportParams.set("sort", sort);
    exportParams.set("direction", direction);
  }
  const exportQuery = exportParams.toString();
  const downloadHref = exportQuery
    ? `/api/invoices/export?${exportQuery}`
    : "/api/invoices/export";
  const [invoices, summary] = await Promise.all([
    listInvoiceRegister({
      search: searchTerm,
      status: statusFilter === "all" ? undefined : statusFilter,
      sort,
      direction,
    }),
    getInvoiceRegisterSummary(),
  ]);

  return (
    <section className="mx-auto w-full max-w-7xl space-y-5">
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Invoices" },
        ]}
      />

      <header className="flex flex-wrap items-start justify-between gap-4 px-1">
        <div>
          <p className="text-sm font-semibold text-teal-800">Billing</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--ink)]">
            Invoices
          </h1>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
          Read only
        </span>
      </header>

      <InvoiceRegisterCharts summary={summary} />

      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <form
            action="/dashboard/invoices"
            className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center"
            method="get"
          >
            <label className="sr-only" htmlFor="invoice-search">
              Search invoices by invoice number, customer, account, or meter
            </label>
            <input
              autoComplete="off"
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20 sm:text-sm"
              defaultValue={searchTerm}
              id="invoice-search"
              maxLength={MAX_SEARCH_LENGTH}
              name="q"
              placeholder="Search invoice, customer, account, or meter"
              type="search"
            />
            {statusFilter !== "all" && (
              <input name="status" type="hidden" value={statusFilter} />
            )}
            {sort && (
              <>
                <input name="sort" type="hidden" value={sort} />
                <input name="direction" type="hidden" value={direction} />
              </>
            )}
            <div className="flex gap-2 sm:shrink-0">
              <button
                className="min-h-11 flex-1 rounded-lg bg-teal-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-900 sm:flex-none"
                type="submit"
              >
                Search
              </button>
              {searchTerm || statusFilter !== "all" ? (
                <Link
                  className="flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  href={
                    sort
                      ? `/dashboard/invoices?sort=${sort}&direction=${direction}`
                      : "/dashboard/invoices"
                  }
                >
                  Clear
                </Link>
              ) : null}
            </div>
          </form>
          <a
            aria-label="Download invoice register as PDF"
            className="flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg border border-teal-800 px-4 py-2.5 text-sm font-semibold text-teal-900 transition hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 sm:w-auto"
            download
            href={downloadHref}
          >
            <svg
              aria-hidden="true"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              viewBox="0 0 24 24"
            >
              <path d="M12 3v12m0 0 4-4m-4 4-4-4" />
              <path d="M5 17v3h14v-3" />
            </svg>
            Download PDF
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-slate-800">
            {invoices.length} {invoices.length === 1 ? "invoice" : "invoices"}
            {searchTerm ? " match this search" : " shown"}
          </p>
          <div className="xl:hidden">
            <TableHeaderFilter
              currentValue={statusFilter}
              label="Status"
              options={INVOICE_STATUS_FILTERS}
              pathname="/dashboard/invoices"
              query={{
                q: searchTerm || undefined,
                sort,
                direction: sort ? direction : undefined,
              }}
              queryKey="status"
            />
          </div>
          <div className="flex items-center gap-1 xl:hidden">
            <span className="text-xs font-medium text-slate-500">Sort</span>
            <TableHeaderSort
              currentDirection={direction}
              currentSort={sort}
              label="invoice number"
              pathname="/dashboard/invoices"
              query={{ q: searchTerm || undefined, status: statusFilter }}
              sortKey="invoice"
            />
          </div>
        </div>
      </div>

      <InvoiceTable
        invoices={invoices}
        searchTerm={searchTerm}
        statusFilter={statusFilter}
        sort={sort}
        direction={direction}
      />

      {invoices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            {searchTerm || statusFilter !== "all"
              ? "No matching invoices"
              : "No invoices yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">
            {searchTerm || statusFilter !== "all"
              ? "Try a different invoice number, customer, account, or meter."
              : "Invoices will appear here after an accepted meter reading generates a bill."}
          </p>
        </div>
      ) : (
        <div className="space-y-3 xl:hidden">
          {invoices.map((invoice) => (
            <InvoiceCard invoice={invoice} key={invoice.id} />
          ))}
        </div>
      )}
    </section>
  );
}
