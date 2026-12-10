import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, ilike, isNotNull, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { MeterCreateForm } from "@/components/meters/meter-form";
import {
  customerMeterAccounts,
  customers,
  meterAssignments,
  meters,
} from "@/lib/db/schema";
import { getActiveSession } from "@/lib/auth/session";
import {
  METER_MANAGE_PERMISSION,
  METER_READ_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import { MeterDirectoryFilter } from "@/components/meters/meter-directory-filter";
import { MaterialIcon } from "@/components/ui/material-icon";
import { ResponsiveCreatePanel } from "@/components/ui/responsive-create-panel";
import {
  getTableAriaSort,
  TableHeaderSort,
} from "@/components/tables/table-header-sort";
import { TableRowDetailsLink } from "@/components/tables/table-row-details-link";

export const instant = false;

export const metadata: Metadata = {
  title: "Meters | Ololua Water Services",
  description: "Search and view meters.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type MeterStatusFilter = "all" | "active" | "defective";
type MeterAssignmentFilter = "all" | "assigned" | "unassigned";

export default async function MetersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    assignment?: string | string[];
    sort?: string | string[];
    direction?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");
  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  const canRead = session.user.accountType === "staff" &&
    await userHasPermission(session.user.id, METER_READ_PERMISSION);
  if (!canRead) {
    return (
      <section className="app-card p-6">
        <h1 className="sr-only text-2xl font-semibold text-slate-950 lg:not-sr-only">Meters</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          You do not have permission to view meters.
        </p>
      </section>
    );
  }

  const canManage = await userHasPermission(session.user.id, METER_MANAGE_PERMISSION);
  const params = await searchParams;
  const searchTerm =
    typeof params.q === "string"
      ? params.q.trim().slice(0, 100)
      : "";
  const statusFilter: MeterStatusFilter =
    params.status === "active" || params.status === "defective"
      ? params.status
      : "all";
  const assignmentFilter: MeterAssignmentFilter =
    params.assignment === "assigned" || params.assignment === "unassigned"
      ? params.assignment
      : "all";
  const sort =
    params.sort === "status" || params.sort === "assigned"
      ? params.sort
      : "serial";
  const direction = params.direction === "desc" ? "desc" : "asc";
  const escapedSearch = searchTerm.replace(/[\\%_]/gu, "\\$&");
  const searchCondition = escapedSearch
    ? or(
        ilike(meters.serialNumber, `%${escapedSearch}%`),
        ilike(customers.fullName, `%${escapedSearch}%`),
        ilike(customerMeterAccounts.accountNumber, `%${escapedSearch}%`),
        ilike(meterAssignments.locationDescription, `%${escapedSearch}%`),
      )
    : undefined;
  const statusCondition =
    statusFilter === "active"
      ? eq(meters.status, "ACTIVE")
      : statusFilter === "defective"
        ? eq(meters.status, "DEFECTIVE")
        : undefined;
  const assignmentCondition =
    assignmentFilter === "assigned"
      ? isNotNull(meterAssignments.id)
      : assignmentFilter === "unassigned"
        ? isNull(meterAssignments.id)
        : undefined;
  const sortColumn =
    sort === "status"
      ? meters.status
      : sort === "assigned"
        ? customers.fullName
        : meters.serialNumber;

  const rows = await db
    .select({
      id: meters.id,
      serialNumber: meters.serialNumber,
      status: meters.status,
      notes: meters.notes,
      createdAt: meters.createdAt,
      assignedCustomerId: customers.id,
      assignedCustomerName: customers.fullName,
      assignedCustomerIsTrashed: customers.isTrashed,
      assignedAccountNumber: customerMeterAccounts.accountNumber,
      assignmentLocation: meterAssignments.locationDescription,
    })
    .from(meters)
    .leftJoin(
      meterAssignments,
      and(
        eq(meterAssignments.meterId, meters.id),
        isNull(meterAssignments.removedAt),
      ),
    )
    .leftJoin(
      customerMeterAccounts,
      eq(meterAssignments.customerMeterAccountId, customerMeterAccounts.id),
    )
    .leftJoin(customers, eq(customerMeterAccounts.customerId, customers.id))
    .where(and(searchCondition, statusCondition, assignmentCondition))
    .orderBy(
      direction === "asc" ? asc(sortColumn) : desc(sortColumn),
      asc(meters.id),
    )
    .limit(100);

  return (
    <section aria-labelledby="meters-title" className="mx-auto w-full max-w-7xl space-y-5">
      <header className="px-1">
        <div>
          <h1
            className="sr-only text-2xl font-bold tracking-tight text-[var(--ink)] lg:not-sr-only"
            id="meters-title"
          >
            Meters
          </h1>
        </div>
      </header>

      {canManage && (
        <ResponsiveCreatePanel
          description="Add a physical meter record. New meters start as active."
          title="Add a meter"
        >
          <MeterCreateForm />
        </ResponsiveCreatePanel>
      )}

      <section
        aria-label="Meter directory"
        className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)] sm:p-5"
      >
        <MeterDirectoryFilter
          key={`${searchTerm}-${statusFilter}-${assignmentFilter}-${sort}-${direction}`}
          assignmentFilter={assignmentFilter}
          direction={direction}
          resultCount={rows.length}
          searchTerm={searchTerm}
          sort={sort}
          statusFilter={statusFilter}
        />
        <div className="m3-table-wrap hidden lg:block">
          <table className="m3-table min-w-[720px] text-left text-sm">
          <thead>
            <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
              <th
                aria-sort={getTableAriaSort("serial", sort, direction)}
                className="px-3 py-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Serial number</span>
                  <TableHeaderSort
                    currentDirection={direction}
                    currentSort={sort}
                    label="serial number"
                    pathname="/dashboard/meters"
                    query={{
                      q: searchTerm || undefined,
                      status: statusFilter,
                      assignment: assignmentFilter,
                    }}
                    sortKey="serial"
                  />
                </div>
              </th>
              <th
                aria-sort={getTableAriaSort("status", sort, direction)}
                className="w-32 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Status</span>
                  <TableHeaderSort
                    currentDirection={direction}
                    currentSort={sort}
                    label="status"
                    pathname="/dashboard/meters"
                    query={{
                      q: searchTerm || undefined,
                      status: statusFilter,
                      assignment: assignmentFilter,
                    }}
                    sortKey="status"
                  />
                </div>
              </th>
              <th
                aria-sort={getTableAriaSort("assigned", sort, direction)}
                className="px-3 py-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Assigned to</span>
                  <TableHeaderSort
                    currentDirection={direction}
                    currentSort={sort}
                    label="assigned customer"
                    pathname="/dashboard/meters"
                    query={{
                      q: searchTerm || undefined,
                      status: statusFilter,
                      assignment: assignmentFilter,
                    }}
                    sortKey="assigned"
                  />
                </div>
              </th>
              <th className="w-20 px-3 py-2 text-right" scope="col">
                Actions
              </th>
            </tr>
          </thead>
          {rows.length > 0 && (
            <tbody>
              {rows.map((meter) => (
                <tr className="text-[var(--ink)]" key={meter.id}>
                  <td className="px-3 py-4">
                    <Link
                      className="font-mono text-sm font-bold text-[var(--blue)] underline-offset-4 hover:underline"
                      href={`/dashboard/meters/${meter.id}`}
                    >
                      {meter.serialNumber}
                    </Link>
                  </td>
                  <td className="px-3 py-4">
                    <span
                      className={
                        meter.status === "ACTIVE"
                          ? "inline-flex rounded-full bg-[var(--ok-bg)] px-3 py-1 text-xs font-bold text-[var(--ok)]"
                          : "inline-flex rounded-full bg-[var(--err-bg)] px-3 py-1 text-xs font-bold text-[var(--err)]"
                      }
                    >
                      {meter.status === "ACTIVE" ? "Active" : "Defective"}
                    </span>
                  </td>
                  <td className="max-w-64 px-3 py-4">
                    {meter.assignedCustomerName && meter.assignedAccountNumber ? (
                      <div className="flex flex-col items-start gap-1">
                        {meter.assignedCustomerIsTrashed ? (
                          <span className="text-sm font-medium text-[var(--ink)]">
                            {meter.assignedCustomerName}
                            <span className="ml-2 rounded-full bg-[var(--surface-container-high)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                              Trashed
                            </span>
                          </span>
                        ) : (
                          <Link
                            className="text-sm font-semibold text-[var(--blue)] underline-offset-4 hover:underline"
                            href={`/dashboard/accounts/customers/${meter.assignedCustomerId}`}
                          >
                            {meter.assignedCustomerName}
                          </Link>
                        )}
                        <span className="font-mono text-xs text-[var(--muted)]">
                          {meter.assignedAccountNumber}
                        </span>
                        {meter.assignmentLocation && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-container)] px-2.5 py-1 text-xs font-medium text-[var(--muted)]">
                            <MaterialIcon name="location_on" size={14} />
                            {meter.assignmentLocation}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex rounded-full bg-[var(--surface-container)] px-3 py-1 text-xs font-semibold text-[var(--muted)]">
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-4 text-right">
                    <TableRowDetailsLink
                      href={`/dashboard/meters/${meter.id}`}
                      label={`View details for meter ${meter.serialNumber}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      <div className="space-y-3 lg:hidden">
        {rows.map((meter) => (
          <article
            className="rounded-2xl bg-[var(--surface-container)] p-4"
            key={meter.id}
          >
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <Link
                  className="font-mono text-base font-bold text-[var(--blue)] underline-offset-4 hover:underline"
                  href={`/dashboard/meters/${meter.id}`}
                >
                  {meter.serialNumber}
                </Link>
                <p className="mt-1 text-xs font-medium text-[var(--muted)]">
                  {meter.assignedCustomerName && meter.assignedAccountNumber
                    ? `${meter.assignedCustomerName} · ${meter.assignedAccountNumber}`
                    : "No active assignment"}
                </p>
              </div>
              <span
                className={
                  meter.status === "ACTIVE"
                    ? "inline-flex rounded-full bg-[var(--ok-bg)] px-3 py-1 text-xs font-bold text-[var(--ok)]"
                    : "inline-flex rounded-full bg-[var(--err-bg)] px-3 py-1 text-xs font-bold text-[var(--err)]"
                }
              >
                {meter.status === "ACTIVE" ? "Active" : "Defective"}
              </span>
            </header>
            {meter.assignmentLocation && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-container-high)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)]">
                <MaterialIcon name="location_on" size={15} />
                {meter.assignmentLocation}
              </p>
            )}
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[var(--muted)]">
                {meter.assignedCustomerName && meter.assignedAccountNumber
                  ? meter.assignedCustomerIsTrashed
                    ? "Customer archived"
                    : "Assigned"
                  : "Unassigned"}
              </span>
              <Link
                className="inline-flex min-h-9 items-center gap-1 rounded-full bg-[var(--surface-container-high)] px-3 text-sm font-bold text-[var(--ink)]"
                href={`/dashboard/meters/${meter.id}`}
              >
                Details
                <MaterialIcon name="arrow_forward" size={16} />
              </Link>
            </div>
          </article>
        ))}
      </div>
      {rows.length === 0 && (
        <p className="rounded-xl bg-[var(--surface-container)] p-4 text-sm text-[var(--muted)]">
          {searchTerm || statusFilter !== "all" || assignmentFilter !== "all"
            ? "No meters match these search and filter settings."
            : "No meters found."}
        </p>
      )}
      </section>
    </section>
  );
}
