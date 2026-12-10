import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { InvoicePaymentControl } from "@/components/meter-billings/invoice-payment-control";
import { InvoiceRegisterCharts } from "@/components/meter-billings/invoice-register-charts";
import { InvoiceRegisterSearch } from "@/components/meter-billings/invoice-register-search";
import { InvoiceStkPushControl } from "@/components/meter-billings/invoice-stk-push-control";
import { PendingStkPushRefresh } from "@/components/meter-billings/pending-stk-push-refresh";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { MaterialIcon } from "@/components/ui/material-icon";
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
import { userHasPermission } from "@/lib/auth/permissions";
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
      return "bg-[var(--ok-bg)] text-[var(--ok)]";
    case "PARTIALLY_PAID":
      return "bg-[var(--warn-bg)] text-[var(--warn)]";
    case "OVERDUE":
      return "bg-[var(--err-bg)] text-[var(--err)]";
    case "CANCELLED":
      return "bg-[var(--surface-container-high)] text-[var(--muted)]";
    case "UNPAID":
      return "bg-[var(--err-bg)] text-[var(--err)]";
  }
}

function InvoiceStatusBadge({
  status,
}: {
  status: InvoiceRegisterItem["status"];
}) {
  return (
    <span
      className={`inline-flex min-h-7 shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${getStatusClasses(status)}`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

function isInvoicePayable(status: InvoiceRegisterItem["status"]): boolean {
  return (
    status === "UNPAID" ||
    status === "PARTIALLY_PAID" ||
    status === "OVERDUE"
  );
}

function getInvoiceDetails(invoice: InvoiceRegisterItem): TableRowDetail[] {
  return [
    { label: "Invoice number", value: invoice.invoiceNumber },
    { label: "Customer", value: invoice.customerName },
    { label: "Customer number", value: invoice.customerNumber },
    { label: "Service account", value: invoice.accountNumber },
    { label: "Meter", value: invoice.meterSerialNumber },
    { label: "Meter location", value: invoice.meterLocation ?? "Not specified" },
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

function getInvoiceFilterHref({
  searchTerm,
  status,
  sort,
  direction,
  groupByCustomer,
  nextStatus,
  nextGrouping,
}: {
  searchTerm: string;
  status: InvoiceStatusFilter;
  sort?: InvoiceRegisterSortKey;
  direction: InvoiceRegisterSortDirection;
  groupByCustomer: boolean;
  nextStatus?: InvoiceStatusFilter;
  nextGrouping?: boolean;
}): string {
  const query = new URLSearchParams();
  if (searchTerm) query.set("q", searchTerm);
  const selectedStatus = nextStatus ?? status;
  if (selectedStatus !== "all") query.set("status", selectedStatus);
  if (sort) {
    query.set("sort", sort);
    query.set("direction", direction);
  }
  if (nextGrouping ?? groupByCustomer) query.set("group", "customer");
  const serialized = query.toString();
  return `/dashboard/invoices${serialized ? `?${serialized}` : ""}`;
}

function getInvoicesByCustomer(invoices: InvoiceRegisterItem[]) {
  const grouped = new Map<string, InvoiceRegisterItem[]>();
  for (const invoice of invoices) {
    const items = grouped.get(invoice.customerNumber) ?? [];
    items.push(invoice);
    grouped.set(invoice.customerNumber, items);
  }
  return [...grouped.entries()].map(([customerNumber, items]) => ({
    customerNumber,
    customerName: items[0]?.customerName ?? "",
    invoices: items,
  }));
}

function InvoiceCard({
  invoice,
  canRecordPayments,
}: {
  invoice: InvoiceRegisterItem;
  canRecordPayments: boolean;
}) {
  return (
    <article className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)]">
      <header className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-all font-mono text-sm font-bold text-[var(--ink)]">
          {invoice.invoiceNumber}
        </h2>
        <InvoiceStatusBadge status={invoice.status} />
      </header>

      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="min-w-0 break-words text-base font-bold leading-snug text-[var(--ink)]">
          {invoice.customerName}
        </p>
        <TableRowDetailsDialog
          closeOnViewportChange
          details={getInvoiceDetails(invoice)}
          rowLayout="space-between"
          title={`Invoice ${invoice.invoiceNumber}`}
          triggerLabel={`View details for invoice ${invoice.invoiceNumber}`}
        />
      </div>

      <p className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--surface-container)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]">
        <MaterialIcon className="shrink-0 text-[var(--blue)]" name="location_on" size={16} />
        <span className="truncate">
          {invoice.meterLocation?.trim() || "Location not specified"} · Meter {invoice.meterSerialNumber}
        </span>
      </p>

      <dl className="mt-3 grid grid-cols-3 gap-x-2 rounded-2xl bg-[var(--surface-container)] p-3 sm:gap-x-4">
        <div className="min-w-0">
          <dt className="text-xs font-medium text-[var(--muted)]">Total</dt>
          <dd className="mt-1 break-words text-xs font-bold tabular-nums text-[var(--ink)] sm:text-sm">
            {formatKes(invoice.adjustedAmount)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium text-[var(--muted)]">Paid</dt>
          <dd className="mt-1 break-words text-xs font-bold tabular-nums text-[var(--ink)] sm:text-sm">
            {formatKes(invoice.allocatedAmount)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-semibold text-[var(--blue)]">Balance due</dt>
          <dd className="mt-1 break-words text-xs font-extrabold tabular-nums text-[var(--blue)] sm:text-sm">
            {formatKes(invoice.outstandingAmount)}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
        Due {formatNairobiDate(invoice.dueDate)}
      </p>

      <div className="mt-3 pt-1">
        {canRecordPayments && isInvoicePayable(invoice.status) && (
          <div className="space-y-2">
            <InvoicePaymentControl
              compact
              customerName={invoice.customerName}
              invoiceId={invoice.id}
              invoiceNumber={invoice.invoiceNumber}
              outstandingAmount={invoice.outstandingAmount}
            />
            <InvoiceStkPushControl
              compact
              customerName={invoice.customerName}
              customerPhone={invoice.customerPhone}
              invoiceId={invoice.id}
              invoiceNumber={invoice.invoiceNumber}
              outstandingAmount={invoice.outstandingAmount}
              stkPaymentCanBeQueried={invoice.stkPaymentCanBeQueried}
              stkPaymentFailureMessage={invoice.stkPaymentFailureMessage}
              stkPaymentId={invoice.stkPaymentId}
              stkPaymentStatus={invoice.stkPaymentStatus}
            />
          </div>
        )}
      </div>
    </article>
  );
}

function InvoiceTable({
  invoices,
  canRecordPayments,
  searchTerm,
  statusFilter,
  sort,
  direction,
  groupByCustomer,
}: {
  invoices: InvoiceRegisterItem[];
  canRecordPayments: boolean;
  searchTerm: string;
  statusFilter: InvoiceStatusFilter;
  sort?: InvoiceRegisterSortKey;
  direction: InvoiceRegisterSortDirection;
  groupByCustomer: boolean;
}) {
  const groups = groupByCustomer
    ? getInvoicesByCustomer(invoices)
    : [{ customerNumber: "chronological", customerName: "", invoices }];

  return (
    <div className="m3-table-wrap hidden rounded-[18px] lg:block">
      <table className="m3-table min-w-[1010px] table-fixed text-left text-sm">
        <caption className="sr-only">Recent customer water invoices</caption>
        <colgroup>
          <col className="w-[125px]" />
          <col className="w-[180px]" />
          <col className="w-[110px]" />
          <col className="w-[115px]" />
          <col className="w-[115px]" />
          <col className="w-[115px]" />
          <col className="w-[100px]" />
          <col className="w-[150px]" />
        </colgroup>
        <thead>
          <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            <th
              aria-sort={getTableAriaSort("invoice", sort, direction)}
              className="px-3 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Invoice</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="invoice number"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter, group: groupByCustomer ? "customer" : undefined }}
                  sortKey="invoice"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("customer", sort, direction)}
              className="px-3 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Customer &amp; location</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="customer"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter, group: groupByCustomer ? "customer" : undefined }}
                  sortKey="customer"
                />
              </div>
            </th>
            <th
              className="px-3 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Status</span>
                <div className="flex items-center">
                  <TableHeaderFilter
                    currentValue={statusFilter}
                    label="Status"
                    options={INVOICE_STATUS_FILTERS}
                    pathname="/dashboard/invoices"
                    query={{
                      q: searchTerm || undefined,
                      sort,
                      direction: sort ? direction : undefined,
                      group: groupByCustomer ? "customer" : undefined,
                    }}
                    queryKey="status"
                  />
                </div>
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("total", sort, direction)}
              className="px-3 py-3 text-right"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="ml-auto">Total</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="total amount"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter, group: groupByCustomer ? "customer" : undefined }}
                  sortKey="total"
                />
              </div>
            </th>
            <th className="px-3 py-3 text-right" scope="col">
              <span className="block text-right">Paid</span>
            </th>
            <th
              aria-sort={getTableAriaSort("outstanding", sort, direction)}
              className="px-3 py-3 text-right"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="ml-auto">Due</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="outstanding amount"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter, group: groupByCustomer ? "customer" : undefined }}
                  sortKey="outstanding"
                />
              </div>
            </th>
            <th
              aria-sort={getTableAriaSort("due", sort, direction)}
              className="px-3 py-3"
              scope="col"
            >
              <div className="flex items-center justify-between gap-1">
                <span>Due date</span>
                <TableHeaderSort
                  currentDirection={direction}
                  currentSort={sort}
                  label="due date"
                  pathname="/dashboard/invoices"
                  query={{ q: searchTerm || undefined, status: statusFilter, group: groupByCustomer ? "customer" : undefined }}
                  sortKey="due"
                />
              </div>
            </th>
            <th className="px-3 py-4 text-center" scope="col">Actions</th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.customerNumber}>
            {groupByCustomer && (
              <tr>
                <th
                  className="px-4 pb-0 pt-4 text-left text-sm font-bold text-[var(--ink)]"
                  colSpan={8}
                  scope="rowgroup"
                >
                  {group.customerName} · {group.invoices.length}{" "}
                  {group.invoices.length === 1 ? "invoice" : "invoices"}
                </th>
              </tr>
            )}
            {group.invoices.map((invoice) => (
            <tr
              className="text-[var(--ink)]"
              key={invoice.id}
            >
              <td className="px-3 py-4 align-top">
                <p className="whitespace-nowrap font-mono text-xs font-bold text-[var(--ink)]">
                  {invoice.invoiceNumber}
                </p>
                <p className="mt-1 text-[11px] leading-4 text-[var(--muted)]">
                  Issued {formatNairobiDateTime(invoice.issuedAt)}
                </p>
              </td>
              <td className="max-w-56 px-4 py-4 align-top">
                <p className="break-words font-bold text-[var(--ink)]">
                  {invoice.customerName}
                </p>
                <p className="mt-1 whitespace-nowrap text-xs text-[var(--muted)]">
                  {invoice.customerNumber}
                </p>
                <span className="mt-2 inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--surface-container)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                  <MaterialIcon className="shrink-0 text-[var(--blue)]" name="location_on" size={15} />
                  <span className="truncate">
                    {invoice.meterLocation?.trim() || "Location not specified"} · {invoice.meterSerialNumber}
                  </span>
                </span>
              </td>
              <td className="px-4 py-4 align-top">
                <InvoiceStatusBadge status={invoice.status} />
                {invoice.stkPaymentStatus === "PENDING" && (
                  <p
                    className="mt-1 inline-flex max-w-full flex-wrap items-center gap-1.5 text-[11px] font-semibold leading-4 text-[var(--warn)]"
                    title={
                      invoice.stkPaymentCanBeQueried
                        ? "An M-Pesa request is still pending."
                        : "No Daraja reference; do not retry yet."
                    }
                  >
                    {invoice.stkPaymentCanBeQueried && (
                      <span aria-hidden="true" className="stk-loading-wave scale-75">
                        <span />
                        <span />
                        <span />
                      </span>
                    )}
                    {invoice.stkPaymentCanBeQueried
                      ? "Waiting for customer PIN"
                      : "STK pending · no ref"}
                  </p>
                )}
                {invoice.stkPaymentStatus === "FAILED" && (
                  <p
                    className="mt-1 max-w-[130px] whitespace-normal text-[11px] font-semibold leading-4 text-[var(--err)]"
                    title={invoice.stkPaymentFailureMessage ?? "STK push failed. Retry available."}
                  >
                    {invoice.stkPaymentFailureMessage ?? "STK push failed. Retry available."}
                  </p>
                )}
              </td>
              <td className="whitespace-nowrap px-4 py-4 text-right align-top">
                <p className="font-bold text-[var(--ink)]">
                  {formatKes(invoice.adjustedAmount)}
                </p>
              </td>
              <td className="whitespace-nowrap px-4 py-4 text-right align-top font-bold text-[var(--ink)]">
                {formatKes(invoice.allocatedAmount)}
              </td>
              <td className="whitespace-nowrap px-4 py-4 text-right align-top font-bold text-[var(--blue)]">
                {formatKes(invoice.outstandingAmount)}
              </td>
              <td className="px-2 py-4 align-top text-[var(--ink)]">
                {formatNairobiDate(invoice.dueDate)}
              </td>
              <td className="px-3 py-4 align-top">
                <div className="flex flex-nowrap items-center justify-start gap-1">
                  {canRecordPayments && isInvoicePayable(invoice.status) && (
                    <>
                      <InvoicePaymentControl
                        dense
                        customerName={invoice.customerName}
                        invoiceId={invoice.id}
                        invoiceNumber={invoice.invoiceNumber}
                        outstandingAmount={invoice.outstandingAmount}
                      />
                      <InvoiceStkPushControl
                        dense
                        customerName={invoice.customerName}
                        customerPhone={invoice.customerPhone}
                        invoiceId={invoice.id}
                        invoiceNumber={invoice.invoiceNumber}
                        outstandingAmount={invoice.outstandingAmount}
                        stkPaymentCanBeQueried={invoice.stkPaymentCanBeQueried}
                        stkPaymentFailureMessage={invoice.stkPaymentFailureMessage}
                        stkPaymentId={invoice.stkPaymentId}
                        stkPaymentStatus={invoice.stkPaymentStatus}
                      />
                    </>
                  )}
                  <TableRowDetailsDialog
                    closeOnViewportChange
                    details={getInvoiceDetails(invoice)}
                    rowLayout="space-between"
                    title={`Invoice ${invoice.invoiceNumber}`}
                    triggerLabel={`View details for invoice ${invoice.invoiceNumber}`}
                  />
                </div>
              </td>
            </tr>
            ))}
          </tbody>
        ))}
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
    group?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");
  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  const canRecordPayments = await userHasPermission(
    session.user.id,
    "payments.record",
  );

  if (!session.canManageStaffAccounts && !canRecordPayments) {
    return (
      <section className="app-card p-6">
        <h1 className="sr-only text-2xl font-extrabold text-[var(--ink)] lg:not-sr-only">Invoices</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          The invoice register is available to administrators and authorized
          payment staff only.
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
  ];
  const sortValue = typeof params.sort === "string" ? params.sort : undefined;
  const sort = allowedSorts.find((allowedSort) => allowedSort === sortValue);
  const direction: InvoiceRegisterSortDirection =
    params.direction === "asc" ? "asc" : "desc";
  const groupByCustomer = params.group === "customer";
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
      includeCustomerPhone: canRecordPayments,
      includeStkPaymentStatus: canRecordPayments,
    }),
    getInvoiceRegisterSummary(),
  ]);

  return (
    <section className="invoice-register-page mx-auto w-full max-w-7xl space-y-5">
      <PendingStkPushRefresh
        active={canRecordPayments && invoices.some(
          (invoice) => invoice.stkPaymentStatus === "PENDING",
        )}
      />
      <div className="hidden lg:block">
        <Breadcrumbs
          items={[
            { label: "Dashboard", href: "/dashboard" },
            { label: "Invoices" },
          ]}
        />
      </div>

      <header className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-2">
          <span className="hidden lg:block">
            <MaterialIcon
              className="text-[var(--blue)]"
              name="receipt_long"
              size={24}
            />
          </span>
          <h1 className="sr-only text-2xl font-extrabold tracking-tight text-[var(--ink)] lg:not-sr-only">
            Invoices
          </h1>
        </div>
        <Link
          aria-current={groupByCustomer ? "page" : undefined}
          aria-label={groupByCustomer ? "Invoices grouped by customer" : "Group invoices by customer"}
          className={`native-press inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition ${
            groupByCustomer
              ? "bg-[#c5e7ff] text-[#001e2c]"
              : "bg-[var(--surface-container)] text-[var(--ink)] hover:bg-[var(--surface-container-high)]"
          }`}
          href={getInvoiceFilterHref({
            searchTerm,
            status: statusFilter,
            sort,
            direction,
            groupByCustomer,
            nextGrouping: !groupByCustomer,
          })}
        >
          <MaterialIcon name="group" size={18} />
          {groupByCustomer ? "Grouped" : "Group"}
        </Link>
      </header>

      <InvoiceRegisterCharts summary={summary} />

      <div className="space-y-4 rounded-[20px] bg-[var(--surface-container-low)] p-3 shadow-[var(--shadow-soft)] sm:p-5">
        <InvoiceRegisterSearch
          direction={direction}
          groupByCustomer={groupByCustomer}
          maxLength={MAX_SEARCH_LENGTH}
          searchTerm={searchTerm}
          sort={sort}
          status={statusFilter === "all" ? undefined : statusFilter}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p aria-live="polite" className="text-sm font-semibold text-[var(--muted)]">
            {invoices.length} {invoices.length === 1 ? "invoice" : "invoices"}
            {searchTerm ? " match this search" : " shown"}
          </p>
          <div className="flex items-center gap-2">
            <TableHeaderSort
              currentDirection={direction}
              currentSort={sort}
              label="invoice number"
              pathname="/dashboard/invoices"
              query={{ q: searchTerm || undefined, status: statusFilter, group: groupByCustomer ? "customer" : undefined }}
              sortKey="invoice"
            />
            <Link
              aria-label="Export invoice register as PDF"
              className="native-press inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#c5e7ff] px-4 text-sm font-bold text-[#001e2c] transition hover:brightness-95"
              download
              href={downloadHref}
              title="Export invoice register as PDF"
            >
              <MaterialIcon name="download" size={18} />
              Export
            </Link>
          </div>
        </div>
        <div aria-label="Filter invoices by status" className="m3-filter-chip-row flex flex-wrap gap-2">
          {INVOICE_STATUS_FILTERS.map((filter) => (
            <Link
              aria-current={statusFilter === filter.value ? "page" : undefined}
              className={`m3-filter-chip inline-flex min-h-9 items-center px-4 text-sm font-semibold transition hover:bg-[var(--surface-container-high)] ${
                statusFilter === filter.value
                  ? "bg-[#c5e7ff] text-[#001e2c]"
                  : "text-[var(--ink)]"
              }`}
              href={getInvoiceFilterHref({
                searchTerm,
                status: statusFilter,
                sort,
                direction,
                groupByCustomer,
                nextStatus: filter.value,
              })}
              key={filter.value}
            >
              {filter.label}
            </Link>
          ))}
        </div>

      <InvoiceTable
        invoices={
          groupByCustomer
            ? [...invoices].sort(
                (left, right) =>
                  left.customerName.localeCompare(right.customerName) ||
                  left.customerNumber.localeCompare(right.customerNumber) ||
                  right.issuedAt.localeCompare(left.issuedAt),
              )
            : invoices
        }
        canRecordPayments={canRecordPayments}
        searchTerm={searchTerm}
        statusFilter={statusFilter}
        sort={sort}
        direction={direction}
        groupByCustomer={groupByCustomer}
      />

      {invoices.length === 0 ? (
        <div className="rounded-2xl bg-[var(--surface-container)] p-8 text-center">
          <h2 className="text-base font-bold text-[var(--ink)]">
            {searchTerm || statusFilter !== "all"
              ? "No matching invoices"
              : "No invoices yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
            {searchTerm || statusFilter !== "all"
              ? "Try a different invoice number, customer, account, or meter."
              : "Invoices will appear here after an accepted meter reading generates a bill."}
          </p>
        </div>
      ) : (
        <div className="space-y-5 lg:hidden">
          {groupByCustomer
            ? getInvoicesByCustomer(
                [...invoices].sort(
                  (left, right) =>
                    left.customerName.localeCompare(right.customerName) ||
                    left.customerNumber.localeCompare(right.customerNumber) ||
                    right.issuedAt.localeCompare(left.issuedAt),
                ),
              ).map((group) => (
                <section aria-label={`Invoices for ${group.customerName}`} key={group.customerNumber}>
                  <h2 className="mb-2 px-1 text-sm font-bold text-[var(--muted)]">
                    {group.customerName} · {group.invoices.length}{" "}
                    {group.invoices.length === 1 ? "invoice" : "invoices"}
                  </h2>
                  <div className="space-y-3">
                    {group.invoices.map((invoice) => (
                      <InvoiceCard
                        canRecordPayments={canRecordPayments}
                        invoice={invoice}
                        key={invoice.id}
                      />
                    ))}
                  </div>
                </section>
              ))
            : invoices.map((invoice) => (
                <InvoiceCard
                  canRecordPayments={canRecordPayments}
                  invoice={invoice}
                  key={invoice.id}
                />
              ))}
        </div>
      )}
      </div>
    </section>
  );
}
