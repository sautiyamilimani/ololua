import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { MeterReadingSubmitForm } from "@/components/meters/meter-reading-submit-form";
import { MeterReadingCorrectionForm } from "@/components/meters/meter-reading-correction-form";
import { MeterReadingsFilter } from "@/components/meters/meter-readings-filter";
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
    <section className="mx-auto w-full max-w-4xl space-y-4">
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Meter readings" },
        ]}
      />

      <header className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div>
          <h1 className="sr-only text-2xl font-extrabold text-[var(--ink)] lg:not-sr-only">
            Meter readings
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Accepted readings and issued invoices.
          </p>
        </div>
        {canSubmit ? (
          <MeterReadingSubmitForm
            assignments={activeAssignments}
            initialAssignmentId={assignmentId}
          />
        ) : (
          <span className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--muted)]">
            Read-only access
          </span>
        )}
      </header>

      <section className="app-card p-4 sm:p-6" aria-labelledby="recent-readings-heading">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              className="text-base font-extrabold text-[var(--ink)]"
              id="recent-readings-heading"
            >
              Accepted readings &amp; invoices
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Showing {readings.length} most recent {readings.length === 1 ? "entry" : "entries"}
            </p>
          </div>
          {hasFilters && (
            <Link
              className="text-sm font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
              href="/dashboard/meter-readings"
            >
              Clear filters
            </Link>
          )}
        </div>

        <MeterReadingsFilter
          assignmentId={assignmentId}
          searchTerm={searchTerm}
          unusualOnly={unusualOnly}
        />

        {readings.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--tint)]/40 p-5 text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">
              {hasFilters
                ? "No readings match the current filter."
                : "No meter readings have been recorded yet."}
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {hasFilters
                ? "Try clearing the search query or switching back to all readings."
                : "Click Add new above to record the first meter reading and issue its invoice."}
            </p>
          </div>
        ) : (
          <ul aria-label="Accepted meter readings" className="mt-4 space-y-2" data-testid="readings-list">
            {readings.map((reading) => (
              <li key={`reading-${reading.id}`}>
                <details className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] transition-colors open:border-[var(--blue)]/50">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-3 sm:px-4 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="truncate text-sm font-bold text-[var(--ink)]">
                          {reading.customerName}
                        </span>
                        <span className="font-mono text-xs font-semibold text-[var(--muted)]">
                          {reading.meterSerialNumber}
                        </span>
                        {reading.unusualConsumptionFlag && (
                          <span className="inline-flex items-center rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn)]">
                            0 m³
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--muted)]">
                        <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
                          {reading.currentReading} m³
                        </span>
                        <span className="font-mono tabular-nums">
                          (+{reading.consumption})
                        </span>
                        <span className="tabular-nums">
                          {formatNairobiDateTime(reading.readingAt)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="text-right">
                        <p className="text-sm font-extrabold tabular-nums text-[var(--ink)]">
                          {reading.invoice
                            ? formatKes(reading.invoice.totalAmount)
                            : "—"}
                        </p>
                        {reading.invoice && (
                          <p className="font-mono text-[11px] font-semibold text-[var(--ok)]">
                            {reading.invoice.invoiceNumber}
                          </p>
                        )}
                      </div>
                      <svg
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform duration-150 group-open:rotate-180"
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        viewBox="0 0 24 24"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </div>
                  </summary>

                  <div className="border-t border-[var(--line)]/70 px-3.5 py-3 text-sm sm:px-4">
                    <dl className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-xs font-semibold text-[var(--muted)]">
                          Previous → Current
                        </dt>
                        <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink)]">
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
                              <span className="font-semibold">
                                {reading.invoice.status}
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
                      <p className="mt-3 rounded-xl border border-[var(--info-bg)] bg-[var(--tint)] px-3 py-2 text-xs text-[var(--ink)]">
                        Net balance adjustment:{" "}
                        <span className="font-bold">
                          {formatBalanceAdjustment(reading.balanceAdjustment)}
                        </span>
                        . Original invoice amounts remain unchanged.
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]/50 pt-2.5 text-xs text-[var(--muted)]">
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
