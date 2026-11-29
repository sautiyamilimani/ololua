import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, ilike, isNotNull, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db";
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
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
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
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="sr-only text-2xl font-semibold text-slate-950 lg:not-sr-only">Meters</h1>
        <p className="mt-3 text-sm text-slate-600">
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
    ? or(ilike(meters.serialNumber, `%${escapedSearch}%`))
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
    <section
      aria-labelledby="meters-title"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mb-2 text-sm font-semibold text-teal-800">Assets</p>
          <h1 className="sr-only text-2xl font-semibold tracking-tight text-slate-950 lg:not-sr-only" id="meters-title">
            Meters
          </h1>
        </div>
        {canManage && (
          <Link
            className="min-h-11 rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white"
            href="/dashboard/meters/new"
          >
            Add meter
          </Link>
        )}
      </header>

      <MeterDirectoryFilter
        assignmentFilter={assignmentFilter}
        direction={direction}
        searchTerm={searchTerm}
        sort={sort}
        statusFilter={statusFilter}
      />
      <div className="mb-3 flex items-center gap-2 sm:hidden">
        <span className="text-xs font-medium text-slate-500">
          Filter assignment
        </span>
        <TableHeaderFilter
          currentValue={assignmentFilter}
          label="Assignment"
          options={[
            { value: "all", label: "All assignments" },
            { value: "assigned", label: "Assigned" },
            { value: "unassigned", label: "Unassigned" },
          ]}
          pathname="/dashboard/meters"
          query={{ q: searchTerm || undefined, status: statusFilter, sort, direction }}
          queryKey="assignment"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[260px] table-fixed text-left sm:min-w-[520px] sm:table-auto md:min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <th
                aria-sort={getTableAriaSort("serial", sort, direction)}
                className="px-3 py-3"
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
                className="w-24 px-3 py-3 sm:w-auto"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Status</span>
                  <div className="flex items-center">
                    <span className="hidden sm:inline-flex">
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
                    </span>
                    <TableHeaderFilter
                      currentValue={statusFilter}
                      label="Status"
                      options={[
                        { value: "all", label: "All statuses" },
                        { value: "active", label: "Active" },
                        { value: "defective", label: "Defective" },
                      ]}
                      pathname="/dashboard/meters"
                      query={{ q: searchTerm || undefined, assignment: assignmentFilter, sort, direction }}
                      queryKey="status"
                    />
                  </div>
                </div>
              </th>
              <th
                aria-sort={getTableAriaSort("assigned", sort, direction)}
                className="hidden px-3 py-3 sm:table-cell"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Assigned to</span>
                  <div className="flex items-center">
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
                    <TableHeaderFilter
                      currentValue={assignmentFilter}
                      label="Assignment"
                      options={[
                        { value: "all", label: "All assignments" },
                        { value: "assigned", label: "Assigned" },
                        { value: "unassigned", label: "Unassigned" },
                      ]}
                      pathname="/dashboard/meters"
                      query={{ q: searchTerm || undefined, status: statusFilter, sort, direction }}
                      queryKey="assignment"
                    />
                  </div>
                </div>
              </th>
              <th className="w-12 px-1 py-4 text-center">
                <span className="sr-only">Actions</span>
              </th>
              </tr>
          </thead>
          {rows.length > 0 && (
            <tbody>
              {rows.map((meter) => (
                <tr className="border-b border-slate-100 text-sm text-slate-700 transition-colors last:border-0 hover:bg-slate-50/70" key={meter.id}>
                  <td className="px-3 py-4">
                    <Link
                      className="font-mono text-sm font-semibold text-teal-900 underline-offset-4 hover:underline"
                      href={`/dashboard/meters/${meter.id}`}
                    >
                      {meter.serialNumber}
                    </Link>
                  </td>
                  <td className="px-3 py-4">
                    <span
                      className={
                        meter.status === "ACTIVE"
                          ? "inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"
                          : "inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"
                      }
                    >
                      {meter.status === "ACTIVE" ? "Active" : "Defective"}
                    </span>
                  </td>
                  <td className="hidden max-w-56 px-3 py-4 sm:table-cell">
                    {meter.assignedCustomerName && meter.assignedAccountNumber ? (
                      <div className="flex flex-col items-start gap-1">
                        {meter.assignedCustomerIsTrashed ? (
                          <span className="text-sm font-medium text-slate-700">
                            {meter.assignedCustomerName}
                            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              Trashed
                            </span>
                          </span>
                        ) : (
                          <Link
                            className="text-sm font-semibold text-teal-900 underline-offset-4 hover:underline"
                            href={`/dashboard/accounts/customers/${meter.assignedCustomerId}`}
                          >
                            {meter.assignedCustomerName}
                          </Link>
                        )}
                        <span className="font-mono text-xs text-slate-500">
                          {meter.assignedAccountNumber}
                        </span>
                      </div>
                    ) : (
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td className="px-1 py-4 text-center">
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
      {rows.length === 0 && (
        <p className="mt-3 text-sm text-slate-600">
          {searchTerm || statusFilter !== "all" || assignmentFilter !== "all"
            ? "No meters match these search and filter settings."
            : "No meters were found."}
        </p>
      )}
    </section>
  );
}
