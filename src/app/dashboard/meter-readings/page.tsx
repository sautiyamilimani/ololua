import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { MeterReadingSubmitForm } from "@/components/meters/meter-reading-submit-form";
import { MeterReadingCorrectionForm } from "@/components/meters/meter-reading-correction-form";
import { MeterReadingsFilter } from "@/components/meters/meter-readings-filter";
import { MobileScrollFab } from "@/components/ui/mobile-scroll-fab";
import { MaterialIcon } from "@/components/ui/material-icon";
import {
  TableRowDetailsDialog,
  type TableRowDetail,
} from "@/components/tables/table-row-details-dialog";
import { getActiveSession } from "@/lib/auth/session";
import {
  METER_READ_PERMISSION,
  READINGS_CORRECT_PERMISSION,
  READINGS_SUBMIT_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import {
  listMeterReadings,
  listSubmittableAssignments,
} from "@/lib/meter-readings/query";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export const instant = false;

export const metadata: Metadata = {
  title: "Meter readings | Ololua Water Services",
  description: "Submit accepted meter readings and inspect issued invoices.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function formatNairobiDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(iso));
}

function formatNairobiDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00+03:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
  }).format(parsed);
}

function formatKes(amount: string): string {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return `KES ${amount}`;
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

function getInvoiceStatusClasses(status: string): string {
  if (status === "PAID") return "bg-[var(--ok-bg)] text-[var(--ok)]";
  if (status === "PARTIALLY_PAID") {
    return "bg-[var(--warn-bg)] text-[var(--warn)]";
  }
  if (status === "UNPAID" || status === "OVERDUE") {
    return "bg-[var(--err-bg)] text-[var(--err)]";
  }
  return "bg-[var(--surface-container-high)] text-[var(--muted)]";
}

function formatBalanceAdjustment(amount: string): string {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric === 0) return "No balance adjustment";
  const formatted = formatKes(String(Math.abs(numeric)));
  return numeric > 0
    ? `${formatted} additional amount owed`
    : `${formatted} credit`;
}

export default async function MeterReadingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    assignmentId?: string | string[];
    unusual?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");
  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  if (session.user.accountType !== "staff") {
    return (
      <section className="app-card p-6">
        <h1 className="sr-only text-2xl font-extrabold text-[var(--ink)] lg:not-sr-only">Meter readings</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          Meter reading capture is only available to authorized staff accounts.
        </p>
      </section>
    );
  }

  const [canSubmit, canReadMeters, canCorrect] = await Promise.all([
    userHasPermission(session.user.id, READINGS_SUBMIT_PERMISSION),
    userHasPermission(session.user.id, METER_READ_PERMISSION),
    userHasPermission(session.user.id, READINGS_CORRECT_PERMISSION),
  ]);

  if (!canSubmit && !canReadMeters) {
    return (
      <section className="app-card p-6">
        <h1 className="sr-only text-2xl font-extrabold text-[var(--ink)] lg:not-sr-only">Meter readings</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          You do not have permission to view or submit meter readings.
        </p>
      </section>
    );
  }

  const params = await searchParams;
  const searchTerm =
    typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const rawAssignmentId =
    typeof params.assignmentId === "string" ? params.assignmentId.trim() : "";
  const assignmentId = UUID_PATTERN.test(rawAssignmentId)
    ? rawAssignmentId
    : undefined;
  const unusualOnly = params.unusual === "1";

  const [readings, activeAssignments] = await Promise.all([
    listMeterReadings({
      search: searchTerm,
      assignmentId,
      unusualOnly,
      limit: 50,
    }),
    canSubmit ? listSubmittableAssignments() : Promise.resolve([]),
  ]);

  const hasFilters = Boolean(searchTerm || assignmentId || unusualOnly);

  return (
    <section className="mx-auto w-full max-w-7xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--ink)]">
            Readings
          </h1>
        </div>
        {canSubmit ? (
          <>
            <div className="hidden lg:block">
              <MeterReadingSubmitForm
                assignments={activeAssignments}
                initialAssignmentId={assignmentId}
              />
            </div>
            <MobileScrollFab breakpoint="lg" label="Meter reading actions">
              <MeterReadingSubmitForm
                assignments={activeAssignments}
                initialAssignmentId={assignmentId}
                compact
              />
            </MobileScrollFab>
          </>
        ) : (
          <span className="rounded-full bg-[var(--surface-container)] px-3.5 py-1.5 text-xs font-semibold text-[var(--muted)]">
            Read-only access
          </span>
        )}
      </header>

      <div className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-[#c5e7ff] px-4 py-2.5 text-sm font-semibold text-[#001e2c]">
        <span className="inline-flex min-w-0 items-center gap-2">
          <MaterialIcon name="water_drop" size={18} />
          <span>
            {readings.length} recent{" "}
            {readings.length === 1 ? "reading" : "readings"}
          </span>
        </span>
        <span className="shrink-0 text-xs font-medium">
          Newest first · billed per meter
        </span>
      </div>

      <section
        className="rounded-[20px] bg-[var(--surface-container-low)] p-3 shadow-[var(--shadow-soft)] sm:p-5"
        aria-label="Accepted meter readings"
      >
        <div className="space-y-3">
          <MeterReadingsFilter
            assignmentId={assignmentId}
            searchTerm={searchTerm}
            unusualOnly={unusualOnly}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p aria-live="polite" className="text-xs font-semibold text-[var(--muted)]">
              Showing {readings.length} of the latest 50 entries
            </p>
            {hasFilters && (
              <Link
                className="text-sm font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
                href="/dashboard/meter-readings"
              >
                Clear filters
              </Link>
            )}
          </div>
        </div>

        {readings.length === 0 && (
          <div className="mt-5 rounded-2xl bg-[var(--surface-container)] p-5 text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">
              {hasFilters
                ? "No readings match the current filter."
                : "No meter readings have been recorded yet."}
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {hasFilters
                ? "Try clearing the search query or switching back to all readings."
                : "Record the first meter reading to generate its invoice."}
            </p>
          </div>
        )}
        <div className="m3-table-wrap mt-4 hidden rounded-[18px] lg:block">
            <table className="m3-table min-w-[850px] text-left text-sm">
              <caption className="sr-only">Accepted meter readings and invoices</caption>
              <thead>
                <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                  <th className="px-3 py-3">Customer &amp; location</th>
                  <th className="px-3 py-3">Meter</th>
                  <th className="px-3 py-3 text-right">Used</th>
                  <th className="px-3 py-3">Invoice</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              {readings.length > 0 && (
                <tbody>
                  {readings.map((reading) => {
                    const details: TableRowDetail[] = [
                      { label: "Customer", value: reading.customerName },
                      { label: "Meter", value: reading.meterSerialNumber },
                      { label: "Service account", value: reading.accountNumber },
                      {
                        label: "Location",
                        value: reading.locationDescription || "Not specified",
                      },
                      {
                        label: "Previous and current readings",
                        value: `${reading.previousReading} → ${reading.currentReading} m³`,
                      },
                      { label: "Consumption", value: `${reading.consumption} m³` },
                      {
                        label: "Invoice",
                        value: reading.invoice
                          ? `${reading.invoice.invoiceNumber} · ${formatKes(reading.invoice.totalAmount)}`
                          : "No invoice linked",
                      },
                      {
                        label: "Invoice status",
                        value: reading.invoice?.status ?? "No invoice linked",
                      },
                      {
                        label: "Due date",
                        value: reading.invoice
                          ? formatNairobiDate(reading.invoice.dueDate)
                          : "Not applicable",
                      },
                      {
                        label: "Submitted by",
                        value: reading.submittedByName ?? "Staff user",
                      },
                      {
                        label: "Submitted at",
                        value: formatNairobiDateTime(reading.readingAt),
                      },
                      { label: "Note", value: reading.notes || "No note" },
                    ];
                    return (
                      <tr key={`reading-table-${reading.id}`}>
                        <td className="px-3 py-4">
                          <p className="font-bold text-[var(--ink)]">
                            {reading.customerName}
                          </p>
                          <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--surface-container-high)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                            <MaterialIcon
                              className="shrink-0 text-[var(--blue)]"
                              name="location_on"
                              size={15}
                            />
                            <span className="truncate">
                              {reading.locationDescription || "Location not specified"}
                            </span>
                          </span>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {formatNairobiDateTime(reading.readingAt)} ·{" "}
                            <span className="font-mono">{reading.meterSerialNumber}</span>
                          </p>
                        </td>
                        <td className="px-3 py-4">
                          <p className="font-mono font-bold tabular-nums text-[var(--ink)]">
                            {reading.previousReading} → {reading.currentReading} m³
                          </p>
                        </td>
                        <td className="px-3 py-4 text-right font-mono font-bold tabular-nums text-[var(--ink)]">
                          + {reading.consumption} m³
                        </td>
                        <td className="px-3 py-4">
                          {reading.invoice ? (
                            <>
                              <p className="font-semibold tabular-nums text-[var(--ink)]">
                                {formatKes(reading.invoice.totalAmount)}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs text-[var(--muted)]">
                                  {reading.invoice.invoiceNumber}
                                </span>
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${getInvoiceStatusClasses(reading.invoice.status)}`}>
                                  {reading.invoice.status.replaceAll("_", " ")}
                                </span>
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-[var(--muted)]">
                              No invoice linked
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex items-center justify-end gap-2">
                            {canCorrect && (
                              <MeterReadingCorrectionForm
                                currentReading={reading.currentReading}
                                readingId={reading.id}
                              />
                            )}
                            <TableRowDetailsDialog
                              closeOnViewportChange
                              details={details}
                              rowLayout="space-between"
                              title={`Reading for ${reading.meterSerialNumber}`}
                              triggerLabel={`View details for reading on meter ${reading.meterSerialNumber}`}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              )}
            </table>
        </div>

        {readings.length > 0 && (
        <ul aria-label="Accepted meter readings" className="mt-4 space-y-3 lg:hidden" data-testid="readings-list">
            {readings.map((reading) => (
              <li key={`reading-${reading.id}`}>
                <details className="group rounded-2xl bg-[var(--surface-container-low)] p-1 shadow-[var(--shadow-soft)] transition-colors open:bg-[var(--surface-container)]">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3.5 py-3 sm:px-4 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="truncate text-sm font-bold text-[var(--ink)]">
                          {reading.customerName}
                        </span>
                        {reading.unusualConsumptionFlag && (
                          <span className="inline-flex items-center rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn)]">
                            0 m³
                          </span>
                        )}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--muted)]">
                        <span className="inline-flex items-center gap-1">
                          <MaterialIcon name="location_on" size={14} />
                          {reading.locationDescription || "Location not specified"}
                        </span>
                        <span className="tabular-nums">
                          {formatNairobiDateTime(reading.readingAt)} ·{" "}
                          {reading.meterSerialNumber}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="text-right">
                        <p className="text-sm font-extrabold tabular-nums text-[var(--ink)]">
                          {reading.invoice
                            ? formatKes(reading.invoice.totalAmount)
                          : "No invoice"}
                        </p>
                        {reading.invoice && (
                          <div className="mt-1 flex flex-col items-end gap-1">
                            <p className="font-mono text-[11px] text-[var(--muted)]">
                              {reading.invoice.invoiceNumber}
                            </p>
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${getInvoiceStatusClasses(reading.invoice.status)}`}>
                              {reading.invoice.status.replaceAll("_", " ")}
                            </span>
                          </div>
                        )}
                      </div>
                      <span className="transition-transform group-open:rotate-180">
                        <MaterialIcon name="expand_more" size={20} />
                      </span>
                    </div>
                  </summary>

                  <div className="px-3.5 py-3 text-sm sm:px-4">
                    <dl className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-xs font-semibold text-[var(--muted)]">
                          Meter reading
                        </dt>
                        <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[var(--ink)]">
                          {reading.previousReading} → {reading.currentReading} m³
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[var(--muted)]">
                          Consumption
                        </dt>
                        <dd className="mt-0.5 font-mono font-bold tabular-nums text-[var(--ink)]">
                          {reading.consumption} m³
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[var(--muted)]">
                          Account &amp; location
                        </dt>
                        <dd className="mt-0.5 text-xs text-[var(--ink)]">
                          <span className="font-mono font-semibold">
                            {reading.accountNumber}
                          </span>{" "}
                          • {reading.serviceVariantName}
                          {reading.locationDescription
                            ? ` • ${reading.locationDescription}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[var(--muted)]">
                          Invoice status
                        </dt>
                        <dd className="mt-0.5 text-xs tabular-nums text-[var(--ink)]">
                          {reading.invoice ? (
                            <>
                              <span className={`inline-flex rounded-full px-2.5 py-1 font-semibold ${getInvoiceStatusClasses(reading.invoice.status)}`}>
                                {reading.invoice.status.replaceAll("_", " ")}
                              </span>{" "}
                              • Due {formatNairobiDate(reading.invoice.dueDate)}
                              <span className="block text-[var(--muted)]">
                                Rate {formatKes(reading.invoice.tariffRate)}/m³
                              </span>
                            </>
                          ) : (
                            <span className="text-[var(--muted)]">
                              No invoice linked
                            </span>
                          )}
                        </dd>
                      </div>
                    </dl>

                    {reading.balanceAdjustment !== "0.00" && (
                      <p className="mt-3 rounded-xl bg-[var(--surface-container)] px-3 py-2 text-xs text-[var(--ink)]">
                        Net balance adjustment:{" "}
                        <span className="font-bold">
                          {formatBalanceAdjustment(reading.balanceAdjustment)}
                        </span>
                        . Original invoice amounts remain unchanged.
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 text-xs text-[var(--muted)]">
                      <div className="space-y-0.5">
                        <p>
                          Submitted by {reading.submittedByName ?? "Staff user"}
                        </p>
                        {reading.notes && (
                          <p className="whitespace-pre-wrap text-[var(--ink)]">
                            Note: {reading.notes}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {canCorrect && (
                          <MeterReadingCorrectionForm
                            currentReading={reading.currentReading}
                            readingId={reading.id}
                          />
                        )}
                        <Link
                          className="font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
                          href={`/dashboard/meters/${reading.meterId}`}
                        >
                          View meter
                        </Link>
                        <Link
                          className="font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
                          href={`/dashboard/accounts/customers/${reading.customerId}`}
                        >
                          View customer
                        </Link>
                      </div>
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
