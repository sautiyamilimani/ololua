import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { customers, users } from "@/lib/db/schema";
import { getActiveSession } from "@/lib/auth/session";
import {
  CUSTOMER_READ_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";
import { TableRowDetailsDialog } from "@/components/tables/table-row-details-dialog";
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
import {
  getTableAriaSort,
  TableHeaderSort,
} from "@/components/tables/table-header-sort";

export const instant = false;

export const metadata: Metadata = {
  title: "Trashed customers | Ololua Water Services",
  description: "View customers moved to trash.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(value);
}

export default async function TrashedCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{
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
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="sr-only text-2xl font-semibold text-slate-950 lg:not-sr-only">Trashed customers</h1>
        <p className="mt-3 text-sm text-slate-600">
          You do not have permission to view customer records.
        </p>
      </section>
    );
  }

  const params = await searchParams;
  const typeFilter =
    params.type === "individual" || params.type === "business"
      ? params.type
      : "all";
  const sort =
    params.sort === "name" ||
    params.sort === "type" ||
    params.sort === "trashed"
      ? params.sort
      : "trashed";
  const direction = params.direction === "desc" ? "desc" : "asc";
  const sortColumn =
    sort === "name"
      ? customers.fullName
      : sort === "type"
        ? customers.customerType
        : customers.trashedAt;

  const rows = await db
    .select({
      id: customers.id,
      customerNumber: customers.customerNumber,
      customerType: customers.customerType,
      fullName: customers.fullName,
      email: customers.email,
      phone: customers.phone,
      trashedAt: customers.trashedAt,
      trashedByName: users.fullName,
    })
    .from(customers)
    .leftJoin(users, eq(customers.trashedBy, users.id))
    .where(
      and(
        eq(customers.isTrashed, true),
        typeFilter === "all" ? undefined : eq(customers.customerType, typeFilter),
      ),
    )
    .orderBy(
      direction === "asc" ? asc(sortColumn) : desc(sortColumn),
      asc(customers.id),
    );

  return (
    <section
      aria-labelledby="trashed-customers-title"
      className="mx-auto w-full max-w-5xl space-y-6"
    >
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Customers", href: "/dashboard/accounts/customers" },
          { label: "Trashed customers" },
        ]}
      />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
      <header className="mb-6">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-700">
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
          </span>
          <div>
            <p className="text-sm font-semibold text-teal-800">Accounts</p>
            <h1
              className="sr-only text-2xl font-semibold tracking-tight text-slate-950 lg:not-sr-only"
              id="trashed-customers-title"
            >
              Trashed customers
            </h1>
          </div>
        </div>
      </header>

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
          pathname="/dashboard/accounts/customers/trashed"
          query={{ sort, direction }}
          queryKey="type"
        />
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[260px] text-left sm:min-w-[520px]">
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
                    pathname="/dashboard/accounts/customers/trashed"
                    query={{ type: typeFilter }}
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
                      pathname="/dashboard/accounts/customers/trashed"
                      query={{ type: typeFilter }}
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
                      pathname="/dashboard/accounts/customers/trashed"
                      query={{ sort, direction }}
                      queryKey="type"
                    />
                  </div>
                </div>
              </th>
              <th
                aria-sort={getTableAriaSort("trashed", sort, direction)}
                className="hidden px-3 py-3 md:table-cell"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Trashed</span>
                  <TableHeaderSort
                    currentDirection={direction}
                    currentSort={sort}
                    label="trashed date"
                    pathname="/dashboard/accounts/customers/trashed"
                    query={{ type: typeFilter }}
                    sortKey="trashed"
                  />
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
                    <p className="font-semibold text-slate-950">{customer.fullName}</p>
                    <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                      {customer.customerNumber}
                    </p>
                    {customer.email && (
                      <p className="mt-1 break-all text-xs text-slate-500">
                        {customer.email}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-500 md:hidden">
                      Trashed {customer.trashedAt ? formatDate(customer.trashedAt) : "date unknown"}
                    </p>
                  </td>
                  <td className="hidden px-3 py-4 capitalize sm:table-cell">
                    {customer.customerType}
                  </td>
                  <td className="hidden px-3 py-4 md:table-cell">
                    {customer.trashedAt ? formatDate(customer.trashedAt) : "Unknown"}
                    {customer.trashedByName
                      ? ` · ${customer.trashedByName}`
                      : ""}
                  </td>
                  <td className="px-1 py-4 text-center">
                    <TableRowDetailsDialog
                      details={[
                        { label: "Customer", value: customer.fullName },
                        { label: "Customer number", value: customer.customerNumber },
                        { label: "Customer type", value: customer.customerType },
                        { label: "Email", value: customer.email ?? "Not provided" },
                        { label: "Phone", value: customer.phone ?? "Not provided" },
                        {
                          label: "Trashed",
                          value: customer.trashedAt
                            ? formatDate(customer.trashedAt)
                            : "Unknown",
                        },
                        {
                          label: "Moved to trash by",
                          value: customer.trashedByName ?? "Unknown",
                        },
                      ]}
                      title={customer.fullName}
                      triggerLabel={`View details for ${customer.fullName}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {rows.length === 0 && (
        <p className="mt-3 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          {typeFilter === "all"
            ? "There are no trashed customers."
            : `There are no trashed ${typeFilter} customers.`}
        </p>
      )}
      </div>
    </section>
  );
}
