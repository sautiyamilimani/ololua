import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import { InvitationActions, type InvitationListItem } from "@/components/auth/manage-invitations";
import { ResponsiveCreatePanel } from "@/components/ui/responsive-create-panel";
import { MaterialIcon } from "@/components/ui/material-icon";
import { CustomerCreateForm } from "@/components/customers/customer-form";
import { CustomerRowInviteAction } from "@/components/customers/customer-row-invite-action";
import { TableHeaderSort, getTableAriaSort } from "@/components/tables/table-header-sort";
import { TableHeaderFilter } from "@/components/tables/table-header-filter";
import { db } from "@/lib/db";
import {
  customerUserAccess,
  customers,
  emailOutbox,
  invitations,
  roles,
  userRoles,
  users,
} from "@/lib/db/schema";
import { getActiveSession } from "@/lib/auth/session";
import {
  CUSTOMER_MANAGE_PERMISSION,
  CUSTOMER_READ_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import { canManageStaffAccounts } from "@/lib/auth/policy";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";

const MAX_SEARCH_LENGTH = 100;
const MAX_RESULTS = 100;
type CustomerFilter =
  | "all"
  | "verified"
  | "no-invite"
  | "pending"
  | "expired"
  | "inactive";
type CustomerPortalStatus = Exclude<CustomerFilter, "all">;
type CustomerTypeFilter = "all" | "individual" | "business";
type CustomerAccountFilter = "all" | "active" | "inactive";

export const instant = false;

export const metadata: Metadata = {
  title: "Customers | Ololua Water Services",
  description: "Search, create, and manage customer records.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function formatDate(value: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(typeof value === "string" ? new Date(value) : value);
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/gu, "\\$&");
}

function getCustomerFilterHref({
  status,
  accountStatus,
  type,
  searchTerm,
  sort,
  direction,
}: {
  status: CustomerFilter;
  accountStatus: CustomerAccountFilter;
  type: CustomerTypeFilter;
  searchTerm: string;
  sort: string;
  direction: "asc" | "desc";
}): string {
  const query = new URLSearchParams();
  if (searchTerm) query.set("q", searchTerm);
  if (status !== "all") query.set("status", status);
  if (accountStatus !== "all") query.set("accountStatus", accountStatus);
  if (type !== "all") query.set("type", type);
  if (sort !== "number") query.set("sort", sort);
  if (direction !== "asc") query.set("direction", direction);
  const serialized = query.toString();
  return `/dashboard/accounts/customers${serialized ? `?${serialized}` : ""}`;
}

function getPortalStatus(
  customer: {
    status: string;
    emailVerifiedAt: Date | null;
  },
  invitation: { status: string; expiresAt: Date } | undefined,
  hasPortalLink: boolean,
  now: Date,
): CustomerPortalStatus {
  if (customer.status !== "active") return "inactive";
  if (
    invitation?.status === "pending" &&
    invitation.expiresAt > now
  ) {
    return "pending";
  }
  if (
    invitation?.status === "expired" ||
    (invitation?.status === "pending" && invitation.expiresAt <= now)
  ) {
    return "expired";
  }
  if (
    hasPortalLink ||
    invitation?.status === "accepted" ||
    customer.emailVerifiedAt !== null
  ) {
    return "verified";
  }
  return "no-invite";
}

function StatusPill({ status }: { status: CustomerPortalStatus }) {
  const styles: Record<CustomerPortalStatus, string> = {
    verified: "bg-[var(--ok-bg)] text-[var(--ok)]",
    "no-invite": "bg-[var(--info-bg)] text-[var(--info)]",
    pending: "bg-[var(--warn-bg)] text-[var(--warn)]",
    expired: "bg-[var(--err-bg)] text-[var(--err)]",
    inactive: "bg-[var(--tint)] text-[var(--muted)]",
  };
  const labels: Record<CustomerPortalStatus, string> = {
    verified: "Verified / Active",
    "no-invite": "Active (No Invite)",
    pending: "Pending Invite",
    expired: "Invite Expired",
    inactive: "Inactive",
  };

  return (
    <span
      className={`inline-flex min-h-7 items-center rounded-full px-3 py-1 text-xs font-bold ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

function ManageLink({
  customerId,
  fullName,
}: {
  customerId: string;
  fullName: string;
}) {
  return (
    <Link
      aria-label={`Manage ${fullName}`}
      className="native-press inline-flex min-h-10 items-center justify-center rounded-full bg-[var(--blue)] px-4 py-2 text-sm font-bold text-white transition hover:brightness-95"
      href={`/dashboard/accounts/customers/${customerId}`}
    >
      Manage
    </Link>
  );
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    accountStatus?: string | string[];
    type?: string | string[];
    sort?: string | string[];
    direction?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");

  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  if (
    session.user.accountType !== "staff" ||
    !(await userHasPermission(session.user.id, CUSTOMER_READ_PERMISSION))
  ) {
    return (
      <section className="app-card p-6">
        <h1 className="text-2xl font-extrabold">Customers</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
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
  const statusFilter: CustomerFilter =
    params.status === "verified" ||
    params.status === "no-invite" ||
    params.status === "pending" ||
    params.status === "expired" ||
    params.status === "inactive"
      ? params.status
      : "all";
  const typeFilter: CustomerTypeFilter =
    params.type === "individual" || params.type === "business"
      ? params.type
      : "all";
  const accountStatusFilter: CustomerAccountFilter =
    params.accountStatus === "active" || params.accountStatus === "inactive"
      ? params.accountStatus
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
  const assignedRoles = await db
    .select({ roleKey: roles.roleKey })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, session.user.id));
  const roleKeys = assignedRoles.map((role) => role.roleKey);
  const canInviteCustomers =
    canManageStaffAccounts("staff", roleKeys) ||
    (await userHasPermission(session.user.id, "invitations.create_customer"));
  const now = new Date();
  const searchPattern = `%${escapeLikePattern(searchTerm)}%`;
  const searchCondition = searchTerm
    ? or(
        ilike(customers.fullName, searchPattern),
        ilike(customers.email, searchPattern),
        ilike(customers.customerNumber, searchPattern),
        ilike(customers.phone, searchPattern),
      )
    : undefined;
  const sortColumn =
    sort === "name"
      ? customers.fullName
      : sort === "type"
        ? customers.customerType
        : sort === "status"
          ? customers.status
          : customers.customerNumber;

  const customerRows = await db
    .select({
      id: customers.id,
      customerNumber: customers.customerNumber,
      customerType: customers.customerType,
      fullName: customers.fullName,
      phone: customers.phone,
      email: customers.email,
      emailVerifiedAt: customers.emailVerifiedAt,
      status: customers.status,
    })
    .from(customers)
    .where(
      and(
        eq(customers.isTrashed, false),
        searchCondition,
        accountStatusFilter === "all"
          ? undefined
          : eq(customers.status, accountStatusFilter),
        typeFilter === "all" ? undefined : eq(customers.customerType, typeFilter),
      ),
    )
    .orderBy(
      direction === "asc" ? asc(sortColumn) : desc(sortColumn),
      asc(customers.id),
    )
    .limit(MAX_RESULTS);
  const customerIds = customerRows.map((customer) => customer.id);
  const [portalAccessRows, invitationRows] =
    customerIds.length === 0
      ? [[], []]
      : await Promise.all([
          db
            .select({
              customerId: customerUserAccess.customerId,
            })
            .from(customerUserAccess)
            .where(
              and(
                inArray(customerUserAccess.customerId, customerIds),
                isNull(customerUserAccess.revokedAt),
              ),
            ),
          db
            .select({
              id: invitations.id,
              customerId: invitations.customerId,
              status: invitations.status,
              invitedEmail: invitations.invitedEmail,
              createdAt: invitations.createdAt,
              expiresAt: invitations.expiresAt,
              roleKey: roles.roleKey,
              roleName: roles.displayName,
              fullName: users.fullName,
            })
            .from(invitations)
            .innerJoin(users, eq(invitations.userId, users.id))
            .innerJoin(roles, eq(invitations.roleId, roles.id))
            .where(inArray(invitations.customerId, customerIds))
            .orderBy(desc(invitations.createdAt), desc(invitations.id)),
        ]);
  const portalLinks = new Set(
    portalAccessRows.map((access) => access.customerId),
  );
  const latestInvitationByCustomer = new Map<
    string,
    (typeof invitationRows)[number]
  >();
  for (const invitation of invitationRows) {
    if (
      invitation.customerId &&
      !latestInvitationByCustomer.has(invitation.customerId)
    ) {
      latestInvitationByCustomer.set(invitation.customerId, invitation);
    }
  }
  const invitationIds = [...latestInvitationByCustomer.values()].map(
    (invitation) => invitation.id,
  );
  const outboxRows =
    invitationIds.length === 0
      ? []
      : await db
          .select({
            idempotencyKey: emailOutbox.idempotencyKey,
            status: emailOutbox.status,
            sentAt: emailOutbox.sentAt,
          })
          .from(emailOutbox)
          .where(
            inArray(
              emailOutbox.idempotencyKey,
              invitationIds.map((id) => `invitation:${id}`),
            ),
          );
  const outboxByInvitationId = new Map(
    outboxRows
      .filter((row) => row.idempotencyKey !== null)
      .map((row) => [
        row.idempotencyKey!.replace(/^invitation:/u, ""),
        { status: row.status, sentAt: row.sentAt },
      ]),
  );

  const displayRows = customerRows
    .map((customer) => {
      const invitation = latestInvitationByCustomer.get(customer.id);
      const status = getPortalStatus(
        customer,
        invitation,
        portalLinks.has(customer.id),
        now,
      );
      const outbox = invitation
        ? outboxByInvitationId.get(invitation.id)
        : undefined;
      const invitationStatus =
        invitation?.status === "pending" && invitation.expiresAt <= now
          ? "expired"
          : invitation?.status;
      const actionInvitation: InvitationListItem | null =
        invitation &&
        (invitationStatus === "pending" || invitationStatus === "expired")
          ? {
              id: invitation.id,
              fullName: invitation.fullName,
              email: invitation.invitedEmail,
              accountType: "customer",
              customerId: customer.id,
              roleKey: invitation.roleKey,
              roleName: invitation.roleName,
              status: invitationStatus,
              createdAt: invitation.createdAt.toISOString(),
              expiresAt: invitation.expiresAt.toISOString(),
              emailStatus:
                (outbox?.status as InvitationListItem["emailStatus"]) ?? null,
              sentAt: outbox?.sentAt?.toISOString() ?? null,
            }
          : null;

      return {
        ...customer,
        status,
        hasPortalLink: portalLinks.has(customer.id),
        invitation,
        actionInvitation,
      };
    })
    .filter((customer) => statusFilter === "all" || customer.status === statusFilter);
  const filters: Array<{ value: CustomerFilter; label: string }> = [
    { value: "all", label: "All customers" },
    { value: "verified", label: "Verified / Active" },
    { value: "no-invite", label: "Active (No Invite)" },
    { value: "pending", label: "Pending Invite" },
    { value: "expired", label: "Invite Expired" },
    { value: "inactive", label: "Inactive" },
  ];

  function getCustomerActions(customer: (typeof displayRows)[number]) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <ManageLink
          customerId={customer.id}
          fullName={customer.fullName}
        />
        {customer.actionInvitation ? (
          <InvitationActions
            canRevoke={
              customer.status === "pending" &&
              canManageStaffAccounts("staff", roleKeys)
            }
            invitation={customer.actionInvitation}
          />
        ) : (customer.status === "no-invite" || customer.status === "verified") &&
          !customer.hasPortalLink &&
          (!customer.invitation || customer.invitation.status === "revoked") &&
          canInviteCustomers ? (
          <CustomerRowInviteAction
            customerId={customer.id}
            email={customer.email}
          />
        ) : null}
      </div>
    );
  }

  function InvitationDetails({
    customer,
  }: {
    customer: (typeof displayRows)[number];
  }) {
    if (customer.actionInvitation) {
      return (
        <div className="mt-3 rounded-[16px] bg-[var(--surface)]/80 px-3 py-2.5 text-xs leading-5 text-[var(--muted)]">
          <p>
            <span className="font-bold text-[var(--ink)]">Sent:</span>{" "}
            {customer.actionInvitation.sentAt
              ? formatDate(customer.actionInvitation.sentAt)
              : customer.actionInvitation.emailStatus === "failed"
                ? "Email delivery failed"
                : "Not confirmed"}
          </p>
          <p>
            <span className="font-bold text-[var(--ink)]">Expires:</span>{" "}
            {formatDate(customer.actionInvitation.expiresAt)}
          </p>
        </div>
      );
    }
    if (customer.status === "verified" && customer.emailVerifiedAt) {
      return (
        <p className="mt-3 text-xs text-[var(--muted)]">
          Email verified {formatDate(customer.emailVerifiedAt)}
        </p>
      );
    }
    if (customer.status === "no-invite") {
      return (
        <p className="mt-3 text-xs text-[var(--muted)]">
          No portal invitation has been issued.
        </p>
      );
    }
    return null;
  }

  return (
    <section aria-labelledby="customers-title" className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <p className="text-sm font-bold text-[var(--blue)]">Accounts</p>
          <h1
            className="mt-2 text-3xl font-extrabold tracking-[-0.03em] text-[var(--ink)]"
            id="customers-title"
          >
            Customers
          </h1>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Customer records and portal access, kept together in one workspace.
          </p>
        </div>
        {canManage && (
          <Link
            aria-label="View trashed customers"
            className="native-press inline-flex min-h-10 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--ink)] transition hover:bg-[var(--tint)]"
            href="/dashboard/accounts/customers/trashed"
          >
            Trashed customers
          </Link>
        )}
      </header>

      {canManage && (
        <ResponsiveCreatePanel
          description="Add the customer's name and contact details. Email and portal access are optional; you can invite them later."
          title="Create a customer"
        >
          <CustomerCreateForm canInviteCustomers={canInviteCustomers} />
        </ResponsiveCreatePanel>
      )}

      <section
        aria-labelledby="customer-list-title"
        className="app-card space-y-5 p-4 sm:p-6"
      >
        <header>
          <h2
            className="text-xl font-extrabold tracking-[-0.02em] text-[var(--ink)]"
            id="customer-list-title"
          >
            Customer directory
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Search by name, email, customer number, or phone.
          </p>
        </header>

        <form
          action="/dashboard/accounts/customers"
          className="flex flex-col gap-3 sm:flex-row"
          method="get"
        >
          <label className="sr-only" htmlFor="customer-search">
            Search by name, email, customer number, or phone
          </label>
          <div className="relative min-w-0 flex-1">
            <MaterialIcon
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              name="search"
              size={20}
            />
            <input
              autoComplete="off"
              className="m3-search-input block min-h-12 w-full py-3 pl-12 pr-4 text-base text-[var(--ink)] outline-none transition placeholder:text-[var(--muted)] focus:ring-4 focus:ring-[var(--blue)]/15"
              defaultValue={searchTerm}
              id="customer-search"
              maxLength={MAX_SEARCH_LENGTH}
              name="q"
              placeholder="Name, email, number, or phone"
              type="search"
            />
          </div>
          {statusFilter !== "all" && (
            <input name="status" type="hidden" value={statusFilter} />
          )}
          {typeFilter !== "all" && (
            <input name="type" type="hidden" value={typeFilter} />
          )}
          {accountStatusFilter !== "all" && (
            <input
              name="accountStatus"
              type="hidden"
              value={accountStatusFilter}
            />
          )}
          <input name="sort" type="hidden" value={sort} />
          <input name="direction" type="hidden" value={direction} />
          <button
            className="native-press min-h-12 rounded-full bg-[var(--blue)] px-6 py-3 text-sm font-bold text-white transition hover:brightness-95 sm:shrink-0"
            type="submit"
          >
            Search
          </button>
        </form>

        <div
          aria-label="Filter customers by portal status"
          className="m3-filter-chip-row flex flex-wrap gap-2 pb-1"
        >
          {filters.map((filter) => {
            const active = statusFilter === filter.value;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`m3-filter-chip native-press inline-flex min-h-10 shrink-0 items-center whitespace-nowrap px-4 py-2 text-sm font-bold transition ${
                  active
                    ? "bg-[#c5e7ff] text-[#001e2c]"
                    : "text-[var(--ink)] hover:bg-[var(--surface-container-high)]"
                }`}
                href={getCustomerFilterHref({
                  status: filter.value,
                  accountStatus: accountStatusFilter,
                  type: typeFilter,
                  searchTerm,
                  sort,
                  direction,
                })}
                key={filter.value}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:hidden">
          <span className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Type
          </span>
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
              accountStatus: accountStatusFilter,
              sort,
              direction,
            }}
            queryKey="type"
          />
          <span className="ml-2 text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Account
          </span>
          <TableHeaderFilter
            currentValue={accountStatusFilter}
            label="Account status"
            options={[
              { value: "all", label: "All account states" },
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive" },
            ]}
            pathname="/dashboard/accounts/customers"
            query={{
              q: searchTerm || undefined,
              status: statusFilter,
              type: typeFilter,
              sort,
              direction,
            }}
            queryKey="accountStatus"
          />
        </div>

        <div className="space-y-3 lg:hidden">
          {displayRows.map((customer) => (
            <article
              className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)]"
              key={customer.id}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words text-base font-extrabold text-[var(--ink)]">
                    {customer.fullName}
                  </h3>
                  <p className="mt-1 font-mono text-xs text-[var(--muted)]">
                    {customer.customerNumber}
                  </p>
                </div>
                <StatusPill status={customer.status} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-[var(--surface-container)] p-3 text-sm">
                <div className="min-w-0">
                  <dt className="text-xs font-semibold text-[var(--muted)]">
                    Phone
                  </dt>
                  <dd className="mt-1 break-words font-medium text-[var(--ink)]">
                    {customer.phone}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-semibold text-[var(--muted)]">
                    Email
                  </dt>
                  <dd className="mt-1 break-all font-medium text-[var(--ink)]">
                    {customer.email ?? "No email provided"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-[var(--muted)]">
                    Type
                  </dt>
                  <dd className="mt-1 capitalize font-medium text-[var(--ink)]">
                    {customer.customerType}
                  </dd>
                </div>
              </dl>
              <InvitationDetails customer={customer} />
              <div className="mt-4 pt-1">
                {getCustomerActions(customer)}
              </div>
            </article>
          ))}
          {displayRows.length === 0 && (
            <p className="rounded-[18px] bg-[var(--surface-container)] p-4 text-sm leading-6 text-[var(--muted)]">
              {searchTerm ||
              statusFilter !== "all" ||
              typeFilter !== "all" ||
              accountStatusFilter !== "all"
                ? "No customers match these search and filter settings."
                : "No customer records were found."}
            </p>
          )}
        </div>

        <div className="m3-table-wrap hidden rounded-[18px] lg:block">
          <table className="m3-table min-w-[980px] text-left">
            <thead>
              <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                <th
                  aria-sort={getTableAriaSort("name", sort, direction)}
                  className="px-4 py-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>Customer</span>
                    <TableHeaderSort
                      currentDirection={direction}
                      currentSort={sort}
                      label="customer name"
                      pathname="/dashboard/accounts/customers"
                      query={{
                        q: searchTerm || undefined,
                        status: statusFilter,
                        accountStatus: accountStatusFilter,
                        type: typeFilter,
                      }}
                      sortKey="name"
                    />
                  </div>
                </th>
                <th
                  aria-sort={getTableAriaSort("type", sort, direction)}
                  className="px-4 py-4"
                >
                  <div className="flex items-center justify-between gap-2">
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
                          accountStatus: accountStatusFilter,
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
                          accountStatus: accountStatusFilter,
                          sort,
                          direction,
                        }}
                        queryKey="type"
                      />
                    </div>
                  </div>
                </th>
                <th className="px-4 py-4">Contact</th>
                <th className="px-4 py-4">Portal access</th>
                <th
                  aria-sort={getTableAriaSort("status", sort, direction)}
                  className="px-4 py-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>Account</span>
                    <div className="flex items-center">
                      <TableHeaderSort
                        currentDirection={direction}
                        currentSort={sort}
                        label="customer account status"
                        pathname="/dashboard/accounts/customers"
                        query={{
                          q: searchTerm || undefined,
                          status: statusFilter,
                          accountStatus: accountStatusFilter,
                          type: typeFilter,
                        }}
                        sortKey="status"
                      />
                      <TableHeaderFilter
                        currentValue={accountStatusFilter}
                        label="Account status"
                        options={[
                          { value: "all", label: "All account states" },
                          { value: "active", label: "Active" },
                          { value: "inactive", label: "Inactive" },
                        ]}
                        pathname="/dashboard/accounts/customers"
                        query={{
                          q: searchTerm || undefined,
                          status: statusFilter,
                          accountStatus: accountStatusFilter,
                          type: typeFilter,
                          sort,
                          direction,
                        }}
                        queryKey="accountStatus"
                      />
                    </div>
                  </div>
                </th>
                <th className="px-4 py-4">Actions</th>
              </tr>
            </thead>
            {displayRows.length > 0 && (
              <tbody>
                {displayRows.map((customer) => (
                  <tr className="text-sm text-[var(--ink)]" key={customer.id}>
                    <td className="max-w-0 px-4 py-4">
                      <p className="break-words font-bold">{customer.fullName}</p>
                      <p className="mt-1 font-mono text-xs text-[var(--muted)]">
                        {customer.customerNumber}
                      </p>
                    </td>
                    <td className="px-4 py-4 capitalize">
                      {customer.customerType}
                    </td>
                    <td className="px-4 py-4">
                      <p className="break-all">{customer.email ?? "No email provided"}</p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        {customer.phone}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <StatusPill status={customer.status} />
                      {customer.actionInvitation && (
                        <div className="mt-2 text-xs leading-5 text-[var(--muted)]">
                          <p>
                            <span className="font-bold text-[var(--ink)]">Sent:</span>{" "}
                            {customer.actionInvitation.sentAt
                              ? formatDate(customer.actionInvitation.sentAt)
                              : customer.actionInvitation.emailStatus === "failed"
                                ? "Email delivery failed"
                                : "Not confirmed"}
                          </p>
                          <p>
                            <span className="font-bold text-[var(--ink)]">Expires:</span>{" "}
                            {formatDate(customer.actionInvitation.expiresAt)}
                          </p>
                        </div>
                      )}
                      {!customer.actionInvitation &&
                        customer.status === "verified" &&
                        customer.emailVerifiedAt && (
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            Verified {formatDate(customer.emailVerifiedAt)}
                          </p>
                        )}
                      {!customer.actionInvitation &&
                        customer.status === "no-invite" && (
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            No portal invitation issued
                          </p>
                        )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${
                          customer.status === "inactive"
                            ? "bg-[var(--tint)] text-[var(--muted)]"
                            : "bg-[var(--ok-bg)] text-[var(--ok)]"
                        }`}
                      >
                        {customer.status === "inactive" ? "Inactive" : "Active"}
                      </span>
                    </td>
                    <td className="px-4 py-4">{getCustomerActions(customer)}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          {displayRows.length === 0 && (
            <p className="mt-3 rounded-xl bg-[var(--surface-container)] p-4 text-sm leading-6 text-[var(--muted)]">
              {searchTerm ||
              statusFilter !== "all" ||
              typeFilter !== "all" ||
              accountStatusFilter !== "all"
                ? "No customers match these search and filter settings."
                : "No customer records were found."}
            </p>
          )}
        </div>
      </section>
    </section>
  );
}
