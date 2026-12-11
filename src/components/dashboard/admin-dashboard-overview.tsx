import Link from "next/link";
import { MaterialIcon, type MaterialIconName } from "@/components/ui/material-icon";
import type { InvoiceRegisterItem } from "@/lib/meter-billings/query";
import type { MeterReadingListItem } from "@/lib/meter-readings/query";
import type { AdminDashboardSummary } from "@/lib/dashboard/overview";

function formatKes(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error("A dashboard invoice amount could not be formatted.");
  }
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatVolume(value: string): string {
  const volume = Number(value);
  if (!Number.isFinite(volume)) {
    throw new Error("A dashboard consumption value could not be formatted.");
  }
  return `${new Intl.NumberFormat("en-KE", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(volume)} m³`;
}

function formatNairobiDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
  }).format(new Date(`${value}T00:00:00+03:00`));
}

function formatNairobiDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(value));
}

function getStatusClasses(status: InvoiceRegisterItem["status"]): string {
  switch (status) {
    case "PAID":
      return "bg-[var(--ok-bg)] text-[var(--ok)]";
    case "PARTIALLY_PAID":
      return "bg-[var(--warn-bg)] text-[var(--warn)]";
    case "OVERDUE":
    case "UNPAID":
      return "bg-[var(--err-bg)] text-[var(--err)]";
    case "CANCELLED":
      return "bg-[var(--surface-container-high)] text-[var(--muted)]";
  }
}

function SummaryCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: MaterialIconName;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <article className="app-card flex min-h-24 items-center justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0">
        <p className="text-sm text-[var(--muted)]">{label}</p>
        <p className="mt-1 break-words text-xl font-extrabold tabular-nums text-[var(--ink)]">
          {value}
        </p>
        {detail && <p className="mt-0.5 text-xs text-[var(--muted)]">{detail}</p>}
      </div>
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--surface-container)] text-[var(--ink)]">
        <MaterialIcon name={icon} size={22} />
      </span>
    </article>
  );
}

function InvoiceStatus({
  status,
}: {
  status: InvoiceRegisterItem["status"];
}) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${getStatusClasses(status)}`}>
      {status.replaceAll("_", " ")}
    </span>
  );
}

function InvoiceRow({ invoice }: { invoice: InvoiceRegisterItem }) {
  return (
    <tr>
      <td className="px-3 py-3.5">
        <p className="font-mono font-bold text-[var(--ink)]">{invoice.invoiceNumber}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Due {formatNairobiDate(invoice.dueDate)}
        </p>
      </td>
      <td className="px-3 py-3.5">
        <p className="font-bold text-[var(--ink)]">{invoice.customerName}</p>
        <p className="mt-1 inline-flex max-w-full items-center gap-1 text-xs font-semibold text-[var(--ink)]">
          <MaterialIcon className="shrink-0 text-[var(--blue)]" name="location_on" size={15} />
          <span className="break-words">
            {invoice.meterLocation?.trim() || "Location not specified"}
          </span>
        </p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Meter {invoice.meterSerialNumber}
        </p>
      </td>
      <td className="px-3 py-3.5">
        <InvoiceStatus status={invoice.status} />
      </td>
      <td className="px-3 py-3.5 text-right text-sm tabular-nums text-[var(--muted)]">
        {formatKes(invoice.adjustedAmount)}
      </td>
      <td className="px-3 py-3.5 text-right text-sm tabular-nums text-[var(--muted)]">
        {formatKes(invoice.allocatedAmount)}
      </td>
      <td className="px-3 py-3.5 text-right">
        <p className="font-extrabold tabular-nums text-[var(--ink)]">
          {formatKes(invoice.outstandingAmount)}
        </p>
        <Link
          className="mt-1 inline-block text-xs font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
          href={`/dashboard/invoices?q=${encodeURIComponent(invoice.invoiceNumber)}`}
          aria-label={`View invoice ${invoice.invoiceNumber}`}
        >
          View
        </Link>
      </td>
    </tr>
  );
}

function InvoiceCard({ invoice }: { invoice: InvoiceRegisterItem }) {
  return (
    <article className="rounded-2xl bg-[var(--surface-container)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-[var(--ink)]">{invoice.customerName}</p>
          <p className="mt-1 inline-flex max-w-full items-center gap-1 text-sm font-semibold text-[var(--ink)]">
            <MaterialIcon className="shrink-0 text-[var(--blue)]" name="location_on" size={16} />
            <span className="break-words">
              {invoice.meterLocation?.trim() || "Location not specified"}
            </span>
          </p>
        </div>
        <InvoiceStatus status={invoice.status} />
      </div>
      <p className="mt-3 font-mono text-xs text-[var(--muted)]">
        {invoice.invoiceNumber} · Due {formatNairobiDate(invoice.dueDate)}
      </p>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-[var(--muted)]">Balance due</p>
          <p className="font-extrabold tabular-nums text-[var(--ink)]">
            {formatKes(invoice.outstandingAmount)}
          </p>
        </div>
        <Link
          className="min-h-10 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--blue)]"
          href={`/dashboard/invoices?q=${encodeURIComponent(invoice.invoiceNumber)}`}
          aria-label={`View invoice ${invoice.invoiceNumber}`}
        >
          View invoice
        </Link>
      </div>
    </article>
  );
}

function ReadingRow({ reading }: { reading: MeterReadingListItem }) {
  return (
    <tr>
      <td className="px-3 py-3.5">
        <p className="font-bold text-[var(--ink)]">{reading.customerName}</p>
        <p className="mt-1 inline-flex max-w-full items-center gap-1 text-xs font-semibold text-[var(--ink)]">
          <MaterialIcon className="shrink-0 text-[var(--blue)]" name="location_on" size={15} />
          <span className="break-words">
            {reading.locationDescription?.trim() || "Location not specified"}
          </span>
        </p>
      </td>
      <td className="px-3 py-3.5">
        <p className="font-mono text-base font-extrabold tabular-nums text-[var(--ink)]">
          {reading.previousReading} → {reading.currentReading} m³
        </p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          {reading.meterSerialNumber} · {formatNairobiDateTime(reading.readingAt)}
        </p>
      </td>
      <td className="px-3 py-3.5 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
        {reading.consumption} m³
      </td>
      <td className="px-3 py-3.5 text-right">
        {reading.invoice ? (
          <>
            <p className="text-sm tabular-nums text-[var(--muted)]">
              {formatKes(reading.invoice.totalAmount)}
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Due {formatNairobiDate(reading.invoice.dueDate)}
            </p>
          </>
        ) : (
          <span className="text-xs text-[var(--muted)]">No invoice</span>
        )}
      </td>
      <td className="px-3 py-3.5 text-right">
        <Link
          className="text-sm font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
          href={`/dashboard/meter-readings?q=${encodeURIComponent(reading.meterSerialNumber)}`}
          aria-label={`View reading for ${reading.meterSerialNumber}`}
        >
          View
        </Link>
      </td>
    </tr>
  );
}

function ReadingCard({ reading }: { reading: MeterReadingListItem }) {
  return (
    <article className="rounded-2xl bg-[var(--surface-container)] p-4">
      <p className="font-bold text-[var(--ink)]">{reading.customerName}</p>
      <p className="mt-1 inline-flex max-w-full items-center gap-1 text-sm font-semibold text-[var(--ink)]">
        <MaterialIcon className="shrink-0 text-[var(--blue)]" name="location_on" size={16} />
        <span className="break-words">
          {reading.locationDescription?.trim() || "Location not specified"}
        </span>
      </p>
      <p className="mt-3 font-mono text-lg font-extrabold tabular-nums text-[var(--ink)]">
        {reading.previousReading} → {reading.currentReading} m³
      </p>
      <p className="mt-1 text-xs text-[var(--muted)]">
        {reading.meterSerialNumber} · {formatNairobiDateTime(reading.readingAt)}
      </p>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-xs text-[var(--muted)]">
          Used <span className="font-semibold text-[var(--ink)]">{reading.consumption} m³</span>
          {reading.invoice && (
            <span className="ml-2">
              · Invoice {formatKes(reading.invoice.totalAmount)}
            </span>
          )}
        </p>
        <Link
          className="shrink-0 text-sm font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
          href={`/dashboard/meter-readings?q=${encodeURIComponent(reading.meterSerialNumber)}`}
          aria-label={`View reading for ${reading.meterSerialNumber}`}
        >
          View
        </Link>
      </div>
    </article>
  );
}

export function AdminDashboardOverview({
  summary,
  invoices,
  readings,
}: {
  summary: AdminDashboardSummary;
  invoices: InvoiceRegisterItem[];
  readings: MeterReadingListItem[];
}) {
  const monthName = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  }).format(new Date());

  return (
    <div className="space-y-5">
      <section aria-label="Water service overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon="group"
          label="Active customers"
          value={summary.activeCustomerCount.toLocaleString("en-KE")}
        />
        <SummaryCard
          icon="water_drop"
          label="Consumption"
          value={formatVolume(summary.monthlyConsumption)}
          detail={monthName}
        />
        <SummaryCard
          icon="receipt_long"
          label="Outstanding balance"
          value={formatKes(summary.outstandingInvoiceAmount)}
        />
        <SummaryCard
          icon="speed"
          label="Available meters"
          value={summary.availableMeterCount.toLocaleString("en-KE")}
        />
      </section>

      <section aria-labelledby="dashboard-open-invoices" className="app-card p-4 sm:p-5">
        <header className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-[var(--ink)]" id="dashboard-open-invoices">
            Open invoices
          </h2>
          <Link
            className="inline-flex min-h-10 items-center gap-1 rounded-full bg-[var(--surface-container)] px-4 text-sm font-bold text-[var(--blue)]"
            href="/dashboard/invoices"
          >
            View all <MaterialIcon name="arrow_forward" size={18} />
          </Link>
        </header>
        {invoices.length === 0 ? (
          <p className="rounded-2xl bg-[var(--surface-container)] p-4 text-sm text-[var(--muted)]">
            No open invoices.
          </p>
        ) : (
          <>
            <div className="m3-table-wrap hidden lg:block">
              <table className="m3-table min-w-[790px] text-left text-sm">
                <caption className="sr-only">Recent open invoices</caption>
                <thead>
                  <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                    <th className="px-3 py-3" scope="col">Invoice</th>
                    <th className="px-3 py-3" scope="col">Customer &amp; location</th>
                    <th className="px-3 py-3" scope="col">Status</th>
                    <th className="px-3 py-3 text-right" scope="col">Total</th>
                    <th className="px-3 py-3 text-right" scope="col">Paid</th>
                    <th className="px-3 py-3 text-right" scope="col">Due</th>
                  </tr>
                </thead>
                <tbody>{invoices.map((invoice) => <InvoiceRow invoice={invoice} key={invoice.id} />)}</tbody>
              </table>
            </div>
            <ul className="space-y-3 lg:hidden">
              {invoices.map((invoice) => (
                <li key={invoice.id}><InvoiceCard invoice={invoice} /></li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="dashboard-recent-readings" className="app-card p-4 sm:p-5">
        <header className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-[var(--ink)]" id="dashboard-recent-readings">
            Recent meter readings
          </h2>
          <Link
            className="inline-flex min-h-10 items-center gap-1 rounded-full bg-[var(--surface-container)] px-4 text-sm font-bold text-[var(--blue)]"
            href="/dashboard/meter-readings"
          >
            View all <MaterialIcon name="arrow_forward" size={18} />
          </Link>
        </header>
        {readings.length === 0 ? (
          <p className="rounded-2xl bg-[var(--surface-container)] p-4 text-sm text-[var(--muted)]">
            No meter readings have been recorded yet.
          </p>
        ) : (
          <>
            <div className="m3-table-wrap hidden lg:block">
              <table className="m3-table min-w-[790px] text-left text-sm">
                <caption className="sr-only">Recent accepted meter readings</caption>
                <thead>
                  <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                    <th className="px-3 py-3" scope="col">Customer &amp; location</th>
                    <th className="px-3 py-3" scope="col">Meter reading</th>
                    <th className="px-3 py-3 text-right" scope="col">Used</th>
                    <th className="px-3 py-3 text-right" scope="col">Invoice</th>
                    <th className="px-3 py-3 text-right" scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>{readings.map((reading) => <ReadingRow key={reading.id} reading={reading} />)}</tbody>
              </table>
            </div>
            <ul className="space-y-3 lg:hidden">
              {readings.map((reading) => (
                <li key={reading.id}><ReadingCard reading={reading} /></li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
