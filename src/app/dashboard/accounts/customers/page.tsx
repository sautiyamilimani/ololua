import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { getActiveSession } from "@/lib/auth/session";
import {
  CUSTOMER_MANAGE_PERMISSION,
  CUSTOMER_READ_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
import {
  getTableAriaSort,
  TableHeaderSort,
} from "@/components/tables/table-header-sort";
import { TableRowDetailsLink } from "@/components/tables/table-row-details-link";

const MAX_SEARCH_LENGTH = 100;
const MAX_RESULTS = 100;

export const instant = false;

export const metadata: Metadata = {
  title: "Customers | Ololua Water Services",
  description: "Search and view customer records.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/gu, "\\$&");
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    type?: string | string[];
    sort?: string | string[];
    direction?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) {
    redirect("/sign-in");
  }

  const session = await getActiveSession(token);
  if (!session) {
    redirect("/sign-in");
  }

  if (
    session.user.accountType !== "staff" ||
    !(await userHasPermission(session.user.id, CUSTOMER_READ_PERMISSION))
  ) {
    return (
      <section
        aria-labelledby="customers-title"
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      >
        <h1
          className="sr-only text-2xl font-semibold tracking-tight text-slate-950 lg:not-sr-only"
          id="customers-title"
        >
          Customers
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          You do not have permission to view customer records.
        </p>
      </section>
    );
  }

  const params = await searchParams;
  const searchTerm =
    typeof params.q === "string"
      ? params.q.trim().slice(0, MAX_SEARCH_LENGTH)
      : "";
  const statusFilter =
    params.status === "active" || params.status === "inactive"
      ? params.status
      : "all";
  const typeFilter =
    params.type === "individual" || params.type === "business"
      ? params.type
      : "all";
  const sort =
    params.sort === "name" ||
    params.sort === "type" ||
    params.sort === "status" ||
    params.sort === "number"
      ? params.sort
      : "number";
  const direction = params.direction === "desc" ? "desc" : "asc";
  const canManage =
    await userHasPermission(session.user.id, CUSTOMER_MANAGE_PERMISSION);

  const searchCondition = searchTerm
    ? or(
        ilike(customers.fullName, `%${escapeLikePattern(searchTerm)}%`),
        ilike(customers.email, `%${escapeLikePattern(searchTerm)}%`),
        ilike(customers.customerNumber, `%${escapeLikePattern(searchTerm)}%`),
        ilike(customers.phone, `%${escapeLikePattern(searchTerm)}%`),
      )
    : undefined;
  const visibleCustomerCondition = and(
    eq(customers.isTrashed, false),
    searchCondition,
    typeFilter === "all" ? undefined : eq(customers.customerType, typeFilter),
    statusFilter === "all" ? undefined : eq(customers.status, statusFilter),
  );
  const sortColumn =
    sort === "name"
      ? customers.fullName
      : sort === "type"
        ? customers.customerType
        : sort === "status"
          ? customers.status
          : customers.customerNumber;

  const rows = await db
    .select({
      id: customers.id,
      customerNumber: customers.customerNumber,
      customerType: customers.customerType,
      fullName: customers.fullName,
      phone: customers.phone,
      email: customers.email,
      status: customers.status,
    })
    .from(customers)
    .where(visibleCustomerCondition)
    .orderBy(
      direction === "asc" ? asc(sortColumn) : desc(sortColumn),
      asc(customers.id),
    )
    .limit(MAX_RESULTS);

  return (
    <section
      aria-labelledby="customers-title"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mb-2 text-sm font-semibold text-teal-800">Accounts</p>
          <h1
            className="sr-only text-2xl font-semibold tracking-tight text-slate-950 lg:not-sr-only"
            id="customers-title"
          >
            Customers
          </h1>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <Link
              aria-label="View trashed customers"
              className="flex size-11 items-center justify-center rounded-lg border border-slate-300 text-slate-600 transition hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950"
              href="/dashboard/accounts/customers/trashed"
              title="Trashed customers"
            >
              <svg
                aria-hidden="true"
                className="size-5"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                viewBox="0 0 24 24"
              >
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14H6L5 6" />
                <path d="M10 10v6M14 10v6" />
              </svg>
            </Link>
            <Link
              className="min-h-11 rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-900"
              href="/dashboard/accounts/customers/new"
            >
              Add customer
            </Link>
          </div>
        )}
      </header>

      <form
        action="/dashboard/accounts/customers"
        className="mb-6 flex flex-col gap-3 sm:flex-row"
        method="get"
      >
        <label className="sr-only" htmlFor="customer-search">
          Search by customer number, name, email, or phone
        </label>
        <input
          autoComplete="off"
          className="block min-h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-teal-700 focus:ring-4 focus:ring-teal-700/15"
          defaultValue={searchTerm}
          id="customer-search"
          maxLength={MAX_SEARCH_LENGTH}
          name="q"
          placeholder="Search number, name, email, or phone"
          type="search"
        />
        {statusFilter !== "all" && (
          <input name="status" type="hidden" value={statusFilter} />
        )}
        {typeFilter !== "all" && (
          <input name="type" type="hidden" value={typeFilter} />
        )}
        <input name="sort" type="hidden" value={sort} />
        <input name="direction" type="hidden" value={direction} />
        <button
          className="min-h-11 w-full shrink-0 rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-900 sm:w-auto"
          type="submit"
        >
          Search
        </button>
      </form>
      <div className="mb-3 flex items-center gap-2 sm:hidden">
        <span className="text-xs font-medium text-slate-500">Filter type</span>
        <TableHeaderFilter
          currentValue={typeFilter}
          label="Customer type"
          options={[
            { value: "all", label: "All types" },
            { value: "individual", label: "Individual" },
            { value: "business", label: "Business" },
          ]}
          pathname="/dashboard/accounts/customers"
          query={{
            q: searchTerm || undefined,
            status: statusFilter,
            sort,
            direction,
          }}
          queryKey="type"
        />
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[260px] table-fixed text-left sm:min-w-[520px] sm:table-auto md:min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <th
                aria-sort={getTableAriaSort("name", sort, direction)}
                className="px-3 py-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Customer</span>
                  <TableHeaderSort
                    currentDirection={direction}
                    currentSort={sort}
                    label="customer name"
                    pathname="/dashboard/accounts/customers"
                    query={{
                      q: searchTerm || undefined,
                      status: statusFilter,
                      type: typeFilter,
                    }}
                    sortKey="name"
                  />
                </div>
              </th>
              <th
                aria-sort={getTableAriaSort("type", sort, direction)}
                className="hidden px-3 py-3 sm:table-cell"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Type</span>
                  <div className="flex items-center">
                    <TableHeaderSort
                      currentDirection={direction}
                      currentSort={sort}
                      label="customer type"
                      pathname="/dashboard/accounts/customers"
                      query={{
                        q: searchTerm || undefined,
                        status: statusFilter,
                        type: typeFilter,
                      }}
                      sortKey="type"
                    />
                    <TableHeaderFilter
                      currentValue={typeFilter}
                      label="Customer type"
                      options={[
                        { value: "all", label: "All types" },
                        { value: "individual", label: "Individual" },
                        { value: "business", label: "Business" },
                      ]}
                      pathname="/dashboard/accounts/customers"
                      query={{
                        q: searchTerm || undefined,
                        status: statusFilter,
                        sort,
                        direction,
                      }}
                      queryKey="type"
                    />
                  </div>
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
                        pathname="/dashboard/accounts/customers"
                        query={{
                          q: searchTerm || undefined,
                          status: statusFilter,
                          type: typeFilter,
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
                        { value: "inactive", label: "Inactive" },
                      ]}
                      pathname="/dashboard/accounts/customers"
                      query={{
                        q: searchTerm || undefined,
                        type: typeFilter,
                        sort,
                        direction,
                      }}
                      queryKey="status"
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
              {rows.map((customer) => (
                  <tr
                    className="border-b border-slate-100 text-sm text-slate-700 transition-colors last:border-0 hover:bg-slate-50/70"
                    key={customer.id}
                  >
                    <td className="max-w-0 px-3 py-4">
                      <p className="break-words font-semibold text-slate-950">
                        {customer.fullName}
                      </p>
                      <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                        {customer.customerNumber}
                      </p>
                      {customer.email && (
                        <p className="mt-1 break-all text-xs text-slate-500">
                          {customer.email}
                        </p>
                      )}
                    </td>
                    <td className="hidden px-3 py-4 capitalize sm:table-cell">
                      {customer.customerType}
                    </td>
                    <td className="px-3 py-4">
                      <span
                        className={
                          customer.status === "active"
                            ? "inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"
                            : "inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                        }
                      >
                        {customer.status === "active" ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-1 py-4 text-center">
                      <TableRowDetailsLink
                        href={`/dashboard/accounts/customers/${customer.id}`}
                        label={`View details for ${customer.fullName}`}
                      />
                    </td>
                  </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {rows.length === 0 && (
        <p className="mt-3 text-sm leading-6 text-slate-600">
          {searchTerm || statusFilter !== "all" || typeFilter !== "all"
            ? "No customers match these search and filter settings."
            : "No customer records were found."}
        </p>
      )}
    </section>
  );
}
