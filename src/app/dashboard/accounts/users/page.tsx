import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import {
  AccountStatusBadge,
  StaffRoleBadge,
  YouBadge,
} from "@/components/auth/account-badges";
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
import {
  getTableAriaSort,
  TableHeaderSort,
} from "@/components/tables/table-header-sort";
import { TableRowDetailsDialog } from "@/components/tables/table-row-details-dialog";
import { TableRowDetailsLink } from "@/components/tables/table-row-details-link";
import { db } from "@/lib/db";
import {
  customerUserAccess,
  customers,
  invitations,
  roles,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getActiveSession } from "@/lib/auth/session";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";

const MAX_SEARCH_LENGTH = 100;
const MAX_RESULTS = 100;
type AccountTypeFilter = "all" | "staff" | "customer";
type AccountStatusFilter = "all" | "invited" | "active" | "suspended" | "disabled";

export const instant = false;

export const metadata: Metadata = {
  title: "Manage users | Ololua Water Services",
  description: "Search and view staff and customer portal accounts.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
  }).format(value);
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/gu, "\\$&");
}

export default async function ManageUsersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    type?: string | string[];
    status?: string | string[];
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

  const params = await searchParams;
  const searchTerm =
    typeof params.q === "string"
      ? params.q.trim().slice(0, MAX_SEARCH_LENGTH)
      : "";
  const accountTypeFilter: AccountTypeFilter =
    params.type === "staff" || params.type === "customer"
      ? params.type
      : "all";
  const statusFilter: AccountStatusFilter =
    params.status === "invited" ||
    params.status === "active" ||
    params.status === "suspended" ||
    params.status === "disabled"
      ? params.status
      : "all";
  const sort =
    params.sort === "name" ||
    params.sort === "type" ||
    params.sort === "role" ||
    params.sort === "status"
      ? params.sort
      : "created";
  const direction = params.direction === "asc" ? "asc" : "desc";

  if (!session.canManageStaffAccounts) {
    return (
      <section
        aria-labelledby="manage-users-title"
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      >
        <h1
          className="sr-only text-2xl font-semibold tracking-tight text-slate-950 lg:not-sr-only"
          id="manage-users-title"
        >
          Manage users
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Only administrators and superadministrators can view user accounts.
        </p>
      </section>
    );
  }

  const searchCondition = searchTerm
    ? or(
        ilike(users.fullName, `%${escapeLikePattern(searchTerm)}%`),
        ilike(users.email, `%${escapeLikePattern(searchTerm)}%`),
      )
    : undefined;
  const sortColumn =
    sort === "name"
      ? users.fullName
      : sort === "type"
        ? users.accountType
        : sort === "status"
          ? users.status
          : users.createdAt;

  const accountRows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      accountType: users.accountType,
      status: users.status,
      createdAt: users.createdAt,
      customerId: customers.id,
      customerNumber: customers.customerNumber,
    })
    .from(users)
    .leftJoin(
      customerUserAccess,
      and(
        eq(customerUserAccess.userId, users.id),
        isNull(customerUserAccess.revokedAt),
      ),
    )
    .leftJoin(customers, eq(customerUserAccess.customerId, customers.id))
    .where(
      and(
        accountTypeFilter === "all"
          ? undefined
          : eq(users.accountType, accountTypeFilter),
        statusFilter === "all" ? undefined : eq(users.status, statusFilter),
        searchCondition,
      ),
    )
    .orderBy(
      direction === "asc" ? asc(sortColumn) : desc(sortColumn),
      asc(users.id),
    )
    .limit(MAX_RESULTS);

  const userIds = accountRows.map((user) => user.id);
  const [assignedRoleRows, pendingInvitationRoleRows] =
    userIds.length === 0
      ? [[], []]
      : await Promise.all([
          db
            .select({
              userId: userRoles.userId,
              roleKey: roles.roleKey,
              roleName: roles.displayName,
            })
            .from(userRoles)
            .innerJoin(roles, eq(userRoles.roleId, roles.id))
            .where(inArray(userRoles.userId, userIds)),
          db
            .select({
              userId: invitations.userId,
              roleKey: roles.roleKey,
              roleName: roles.displayName,
            })
            .from(invitations)
            .innerJoin(roles, eq(invitations.roleId, roles.id))
            .where(
              and(
                inArray(invitations.userId, userIds),
                eq(invitations.status, "pending"),
                gt(invitations.expiresAt, new Date()),
              ),
            ),
        ]);

  const rolesByUser = new Map<
    string,
    Map<string, { roleKey: string; roleName: string }>
  >();

  for (const role of assignedRoleRows) {
    const userRoles = rolesByUser.get(role.userId) ?? new Map();
    userRoles.set(role.roleKey, role);
    rolesByUser.set(role.userId, userRoles);
  }

  for (const invitation of pendingInvitationRoleRows) {
    const userRoles = rolesByUser.get(invitation.userId) ?? new Map();
    userRoles.set(invitation.roleKey, invitation);
    rolesByUser.set(invitation.userId, userRoles);
  }

  const displayedAccountRows =
    sort === "role"
      ? [...accountRows].sort((left, right) => {
          const leftRoles = [
            ...(rolesByUser.get(left.id)?.values() ?? []),
          ]
            .map((role) => role.roleName)
            .sort()
            .join(", ");
          const rightRoles = [
            ...(rolesByUser.get(right.id)?.values() ?? []),
          ]
            .map((role) => role.roleName)
            .sort()
            .join(", ");
          const result = leftRoles.localeCompare(rightRoles);
          if (result !== 0) return direction === "asc" ? result : -result;
          return left.id.localeCompare(right.id);
        })
      : accountRows;

  return (
    <section
      aria-labelledby="manage-users-title"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <header className="mb-6">
        <p className="mb-2 text-sm font-semibold text-teal-800">Accounts</p>
        <h1
          className="sr-only text-2xl font-semibold tracking-tight text-slate-950 lg:not-sr-only"
          id="manage-users-title"
        >
          Manage users
        </h1>
      </header>

      <form
        action="/dashboard/accounts/users"
        className="mb-6 flex flex-col gap-3 sm:flex-row"
        method="get"
      >
        <label className="sr-only" htmlFor="user-search">
          Search by name or email
        </label>
        <input
          autoComplete="off"
          className="block min-h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-teal-700 focus:ring-4 focus:ring-teal-700/15"
          defaultValue={searchTerm}
          id="user-search"
          maxLength={MAX_SEARCH_LENGTH}
          name="q"
          placeholder="Search name or email"
          type="search"
        />
        {accountTypeFilter !== "all" && (
          <input name="type" type="hidden" value={accountTypeFilter} />
        )}
        {statusFilter !== "all" && (
          <input name="status" type="hidden" value={statusFilter} />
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
        <span className="text-xs font-medium text-slate-500">Filter</span>
        <TableHeaderFilter
          currentValue={accountTypeFilter}
          label="Account type"
          options={[
            { value: "all", label: "All accounts" },
            { value: "staff", label: "Staff" },
            { value: "customer", label: "Customers" },
          ]}
          pathname="/dashboard/accounts/users"
          query={{ q: searchTerm || undefined, status: statusFilter, sort, direction }}
          queryKey="type"
        />
        <TableHeaderFilter
          currentValue={statusFilter}
          label="Status"
          options={[
            { value: "all", label: "All statuses" },
            { value: "invited", label: "Invited" },
            { value: "active", label: "Active" },
            { value: "suspended", label: "Suspended" },
            { value: "disabled", label: "Disabled" },
          ]}
          pathname="/dashboard/accounts/users"
          query={{ q: searchTerm || undefined, type: accountTypeFilter, sort, direction }}
          queryKey="status"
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
                      <span>Name</span>
                      <TableHeaderSort
                        currentDirection={direction}
                        currentSort={sort}
                        label="name"
                        pathname="/dashboard/accounts/users"
                        query={{
                          q: searchTerm || undefined,
                          type: accountTypeFilter,
                          status: statusFilter,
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
                      <span>Account type</span>
                      <div className="flex items-center">
                        <TableHeaderSort
                          currentDirection={direction}
                          currentSort={sort}
                          label="account type"
                          pathname="/dashboard/accounts/users"
                          query={{ q: searchTerm || undefined, type: accountTypeFilter, status: statusFilter }}
                          sortKey="type"
                        />
                        <TableHeaderFilter
                          currentValue={accountTypeFilter}
                          label="Account type"
                          options={[
                            { value: "all", label: "All accounts" },
                            { value: "staff", label: "Staff" },
                            { value: "customer", label: "Customers" },
                          ]}
                          pathname="/dashboard/accounts/users"
                          query={{ q: searchTerm || undefined, status: statusFilter, sort, direction }}
                          queryKey="type"
                        />
                      </div>
                    </div>
                  </th>
                  <th
                    aria-sort={getTableAriaSort("role", sort, direction)}
                    className="hidden px-3 py-3 lg:table-cell"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>Role</span>
                      <TableHeaderSort
                        currentDirection={direction}
                        currentSort={sort}
                        label="role"
                        pathname="/dashboard/accounts/users"
                        query={{ q: searchTerm || undefined, type: accountTypeFilter, status: statusFilter }}
                        sortKey="role"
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
                            pathname="/dashboard/accounts/users"
                            query={{ q: searchTerm || undefined, type: accountTypeFilter, status: statusFilter }}
                            sortKey="status"
                          />
                        </span>
                        <TableHeaderFilter
                          currentValue={statusFilter}
                          label="Status"
                          options={[
                            { value: "all", label: "All statuses" },
                            { value: "invited", label: "Invited" },
                            { value: "active", label: "Active" },
                            { value: "suspended", label: "Suspended" },
                            { value: "disabled", label: "Disabled" },
                          ]}
                          pathname="/dashboard/accounts/users"
                          query={{ q: searchTerm || undefined, type: accountTypeFilter, sort, direction }}
                          queryKey="status"
                        />
                      </div>
                    </div>
                  </th>
                  <th
                    aria-sort={getTableAriaSort("created", sort, direction)}
                    className="hidden px-3 py-3 lg:table-cell"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>Created</span>
                      <TableHeaderSort
                        currentDirection={direction}
                        currentSort={sort}
                        label="created date"
                        pathname="/dashboard/accounts/users"
                        query={{ q: searchTerm || undefined, type: accountTypeFilter, status: statusFilter }}
                        sortKey="created"
                      />
                    </div>
                  </th>
                  <th className="w-12 px-1 py-4 text-center">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
          </thead>
          {displayedAccountRows.length > 0 && (
            <tbody>
              {displayedAccountRows.map((user) => (
                  <tr
                    className="border-b border-slate-100 text-sm text-slate-700 transition-colors last:border-0 hover:bg-slate-50/70"
                    key={user.id}
                  >
                    <td className="max-w-0 px-3 py-4 font-semibold text-slate-950">
                      <p className="break-words">{user.fullName}</p>
                      <p className="mt-1 break-all text-xs font-normal text-slate-500">
                        {user.email}
                      </p>
                      {user.id === session.user.id && <YouBadge />}
                    </td>
                    <td className="hidden px-3 py-4 sm:table-cell">
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        {user.accountType === "staff" ? "Staff" : "Customer"}
                      </span>
                      {user.customerNumber && (
                        <span className="mt-1 block font-mono text-xs text-slate-500">
                          {user.customerNumber}
                        </span>
                      )}
                    </td>
                    <td className="hidden px-3 py-4 lg:table-cell">
                      <div className="flex flex-wrap gap-1.5">
                        {[...(rolesByUser.get(user.id)?.values() ?? [])].map(
                          (role) => (
                            <StaffRoleBadge
                              key={role.roleKey}
                              roleKey={role.roleKey}
                              roleName={role.roleName}
                            />
                          ),
                        )}
                        {rolesByUser.has(user.id) ? null : "—"}
                      </div>
                    </td>
                    <td className="px-3 py-4">
                      <AccountStatusBadge status={user.status} />
                    </td>
                    <td className="hidden px-3 py-4 lg:table-cell">
                      {formatDate(user.createdAt)}
                    </td>
                    <td className="px-1 py-4 text-center">
                      {user.accountType === "staff" ? (
                        <TableRowDetailsLink
                          href={`/dashboard/accounts/users/${user.id}`}
                          label={`View details for ${user.fullName}`}
                        />
                      ) : user.customerId ? (
                        <TableRowDetailsLink
                          href={`/dashboard/accounts/customers/${user.customerId}`}
                          label={`View details for ${user.fullName}`}
                        />
                      ) : (
                        <TableRowDetailsDialog
                          details={[
                            { label: "Name", value: user.fullName },
                            { label: "Email", value: user.email },
                            {
                              label: "Account type",
                              value:
                                user.accountType === "staff"
                                  ? "Staff"
                                  : "Customer",
                            },
                            {
                              label: "Roles",
                              value: [
                                ...(rolesByUser.get(user.id)?.values() ?? []),
                              ]
                                .map((role) => role.roleName)
                                .join(", ") || "No roles assigned",
                            },
                            { label: "Status", value: user.status },
                            {
                              label: "Created",
                              value: formatDate(user.createdAt),
                            },
                          ]}
                          title={user.fullName}
                          triggerLabel={`View details for ${user.fullName}`}
                        />
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          )}
        </table>
      </div>
      {displayedAccountRows.length === 0 && (
        <p className="mt-3 text-sm leading-6 text-slate-600">
          {searchTerm || accountTypeFilter !== "all" || statusFilter !== "all"
            ? "No user accounts match these search and filter settings."
            : "No user accounts were found."}
        </p>
      )}
    </section>
  );
}
