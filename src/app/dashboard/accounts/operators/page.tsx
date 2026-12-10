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
  or,
} from "drizzle-orm";
import { InviteUserForm } from "@/components/auth/invite-user-form";
import {
  InvitationActions,
  type InvitationListItem,
} from "@/components/auth/manage-invitations";
import { StaffRoleBadge, YouBadge } from "@/components/auth/account-badges";
import { MaterialIcon } from "@/components/ui/material-icon";
import { ResponsiveCreatePanel } from "@/components/ui/responsive-create-panel";
import { TableHeaderSort, getTableAriaSort } from "@/components/tables/table-header-sort";
import { db } from "@/lib/db";
import {
  emailOutbox,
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
type OperatorFilter = "all" | "accepted" | "pending" | "expired";
type OperatorStatus = Exclude<OperatorFilter, "all">;

export const instant = false;

export const metadata: Metadata = {
  title: "Operators | Ololua Water Services",
  description: "Invite and manage Ololua Water Services operators.",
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

function getFilterHref(
  status: OperatorFilter,
  searchTerm: string,
  sort: string,
  direction: "asc" | "desc",
): string {
  const query = new URLSearchParams();
  if (searchTerm) query.set("q", searchTerm);
  if (status !== "all") query.set("status", status);
  if (sort !== "created") query.set("sort", sort);
  if (direction !== "desc") query.set("direction", direction);
  const serialized = query.toString();
  return `/dashboard/accounts/operators${serialized ? `?${serialized}` : ""}`;
}

function getInvitationStatus(
  status: string | undefined,
  expiresAt: Date | undefined,
  now: Date,
): "pending" | "expired" | "archived" {
  if (status === "revoked") return "archived";
  if (
    status === "pending" &&
    expiresAt !== undefined &&
    expiresAt > now
  ) {
    return "pending";
  }
  return "expired";
}

function StatusPill({
  status,
}: {
  status: "accepted" | "pending" | "expired";
}) {
  const styles = {
    accepted: "bg-[var(--ok-bg)] text-[var(--ok)]",
    pending: "bg-[var(--warn-bg)] text-[var(--warn)]",
    expired: "bg-[var(--err-bg)] text-[var(--err)]",
  };
  const labels = {
    accepted: "Accepted",
    pending: "Pending",
    expired: "Expired",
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
  userId,
  fullName,
}: {
  userId: string;
  fullName: string;
}) {
  return (
    <Link
      aria-label={`Manage ${fullName}`}
      className="native-press inline-flex min-h-10 items-center justify-center rounded-full bg-[var(--blue)] px-4 py-2 text-sm font-bold text-white transition hover:brightness-95"
      href={`/dashboard/accounts/users/${userId}`}
    >
      Manage
    </Link>
  );
}

export default async function OperatorsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    sort?: string | string[];
    direction?: string | string[];
  }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");

  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");

  if (!session.canManageStaffAccounts) {
    return (
      <section className="app-card p-6">
        <h1 className="text-2xl font-extrabold">Operators</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          Only administrators and superadministrators can manage operator accounts.
        </p>
      </section>
    );
  }

  const params = await searchParams;
  const searchTerm =
    typeof params.q === "string"
      ? params.q.trim().slice(0, MAX_SEARCH_LENGTH)
      : "";
  const statusFilter: OperatorFilter =
    params.status === "accepted" ||
    params.status === "pending" ||
    params.status === "expired"
      ? params.status
      : "all";
  const sort =
    params.sort === "name" ||
    params.sort === "role" ||
    params.sort === "status"
      ? params.sort
      : "created";
  const direction = params.direction === "asc" ? "asc" : "desc";
  const now = new Date();
  const searchPattern = `%${escapeLikePattern(searchTerm)}%`;
  const matchingAssignedRoleUsers = db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(ilike(roles.displayName, searchPattern));
  const matchingInvitationRoleUsers = db
    .select({ userId: invitations.userId })
    .from(invitations)
    .innerJoin(roles, eq(invitations.roleId, roles.id))
    .where(ilike(roles.displayName, searchPattern));
  const searchCondition = searchTerm
    ? or(
        ilike(users.fullName, searchPattern),
        ilike(users.email, searchPattern),
        ilike(users.phoneNumber, searchPattern),
        inArray(users.id, matchingAssignedRoleUsers),
        inArray(users.id, matchingInvitationRoleUsers),
      )
    : undefined;
  const sortColumn =
    sort === "name"
      ? users.fullName
      : sort === "status"
        ? users.status
        : users.createdAt;

  const accountRows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      phone: users.phoneNumber,
      status: users.status,
      emailVerifiedAt: users.emailVerifiedAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.accountType, "staff"), searchCondition))
    .orderBy(
      direction === "asc" ? asc(sortColumn) : desc(sortColumn),
      asc(users.id),
    )
    .limit(MAX_RESULTS);
  const userIds = accountRows.map((user) => user.id);
  const [assignedRoleRows, invitationRows] =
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
            .where(inArray(userRoles.userId, userIds))
            .orderBy(asc(roles.displayName)),
          db
            .select({
              id: invitations.id,
              userId: invitations.userId,
              customerId: invitations.customerId,
              status: invitations.status,
              invitedEmail: invitations.invitedEmail,
              createdAt: invitations.createdAt,
              expiresAt: invitations.expiresAt,
              roleKey: roles.roleKey,
              roleName: roles.displayName,
            })
            .from(invitations)
            .innerJoin(roles, eq(invitations.roleId, roles.id))
            .where(inArray(invitations.userId, userIds))
            .orderBy(desc(invitations.createdAt), desc(invitations.id)),
        ]);

  const latestInvitationByUser = new Map<
    string,
    (typeof invitationRows)[number]
  >();
  for (const invitation of invitationRows) {
    if (!latestInvitationByUser.has(invitation.userId)) {
      latestInvitationByUser.set(invitation.userId, invitation);
    }
  }

  const latestInvitationIds = [...latestInvitationByUser.values()].map(
    (invitation) => invitation.id,
  );
  const outboxRows =
    latestInvitationIds.length === 0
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
              latestInvitationIds.map((id) => `invitation:${id}`),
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
  const rolesByUser = new Map<
    string,
    Array<{ roleKey: string; roleName: string }>
  >();
  for (const role of assignedRoleRows) {
    const userRoles = rolesByUser.get(role.userId) ?? [];
    userRoles.push({ roleKey: role.roleKey, roleName: role.roleName });
    rolesByUser.set(role.userId, userRoles);
  }

  const displayedRows = accountRows.flatMap((user) => {
    const invitation = latestInvitationByUser.get(user.id);
    let status: OperatorStatus;
    if (user.status === "invited") {
      const invitationStatus = getInvitationStatus(
        invitation?.status,
        invitation?.expiresAt,
        now,
      );
      if (invitationStatus === "archived") return [];
      status = invitationStatus;
    } else {
      status = "accepted";
    }
    if (statusFilter !== "all" && statusFilter !== status) {
      return [];
    }

    const roleList =
      user.status === "invited" && invitation
        ? [{ roleKey: invitation.roleKey, roleName: invitation.roleName }]
        : rolesByUser.get(user.id) ?? [];
    const roleLabel = roleList
      .map((role) => role.roleName)
      .sort((left, right) => left.localeCompare(right))
      .join(", ");
    const outbox = invitation
      ? outboxByInvitationId.get(invitation.id)
      : undefined;
    const actionInvitation: InvitationListItem | null =
      invitation && (status === "pending" || status === "expired")
        ? {
            id: invitation.id,
            fullName: user.fullName,
            email: invitation.invitedEmail,
            accountType: "staff",
            customerId: null,
            roleKey: invitation.roleKey,
            roleName: invitation.roleName,
            status,
            createdAt: invitation.createdAt.toISOString(),
            expiresAt: invitation.expiresAt.toISOString(),
            emailStatus: (outbox?.status as InvitationListItem["emailStatus"]) ?? null,
            sentAt: outbox?.sentAt?.toISOString() ?? null,
          }
        : null;

    return [
      {
        ...user,
        accountStatus: user.status,
        status,
        roleList,
        roleLabel,
        invitation: actionInvitation,
      },
    ];
  });
  const sortedRows =
    sort === "role"
      ? [...displayedRows].sort((left, right) => {
          const result = left.roleLabel.localeCompare(right.roleLabel);
          if (result !== 0) return direction === "asc" ? result : -result;
          return left.id.localeCompare(right.id);
        })
      : displayedRows;

  const filters: Array<{ value: OperatorFilter; label: string }> = [
    { value: "all", label: "All operators" },
    { value: "accepted", label: "Accepted" },
    { value: "pending", label: "Pending" },
    { value: "expired", label: "Expired" },
  ];

  return (
    <section aria-labelledby="operators-title" className="space-y-6">
      <header className="px-1">
        <p className="text-sm font-bold text-[var(--blue)]">Accounts</p>
        <h1
          className="mt-2 text-3xl font-extrabold tracking-[-0.03em] text-[var(--ink)]"
          id="operators-title"
        >
          Operators
        </h1>
        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
          Invite staff and manage access for the people who operate the service.
        </p>
      </header>

      <ResponsiveCreatePanel
        description="Create an operator account by sending an email invitation. The operator verifies the address and chooses a password when accepting."
        title="Invite an operator"
      >
        <InviteUserForm />
      </ResponsiveCreatePanel>

      <section
        aria-labelledby="operator-list-title"
        className="app-card space-y-5 p-4 sm:p-6"
      >
        <header>
          <h2
            className="text-xl font-extrabold tracking-[-0.02em] text-[var(--ink)]"
            id="operator-list-title"
          >
            Operator directory
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Search by name, email, role, or contact number.
          </p>
        </header>

        <form
          action="/dashboard/accounts/operators"
          className="flex flex-col gap-3 sm:flex-row"
          method="get"
        >
          <label className="sr-only" htmlFor="operator-search">
            Search operators by name, email, role, or contact number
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
              id="operator-search"
              maxLength={MAX_SEARCH_LENGTH}
              name="q"
              placeholder="Name, email, role, or phone"
              type="search"
            />
          </div>
          {statusFilter !== "all" && (
            <input name="status" type="hidden" value={statusFilter} />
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
          aria-label="Filter operators by invitation status"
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
                href={getFilterHref(
                  filter.value,
                  searchTerm,
                  sort,
                  direction,
                )}
                key={filter.value}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>

        <div className="space-y-3 lg:hidden">
          {sortedRows.map((operator) => (
            <article
              className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)]"
              key={operator.id}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words text-base font-extrabold text-[var(--ink)]">
                    {operator.fullName}
                  </h3>
                  {operator.id === session.user.id && <YouBadge />}
                  <p className="mt-1 break-all text-sm text-[var(--muted)]">
                    {operator.email}
                  </p>
                  {operator.phone && (
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      {operator.phone}
                    </p>
                  )}
                </div>
                <StatusPill status={operator.status} />
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {operator.roleList.length > 0 ? (
                  operator.roleList.map((role) => (
                    <StaffRoleBadge
                      key={role.roleKey}
                      roleKey={role.roleKey}
                      roleName={role.roleName}
                    />
                  ))
                ) : (
                  <span className="text-sm text-[var(--muted)]">
                    Role not assigned
                  </span>
                )}
              </div>

              {operator.invitation ? (
                <div className="mt-3 rounded-[16px] bg-[var(--surface)]/80 px-3 py-2.5 text-xs leading-5 text-[var(--muted)]">
                  <p>
                    <span className="font-bold text-[var(--ink)]">Sent:</span>{" "}
                    {operator.invitation.sentAt
                      ? formatDate(operator.invitation.sentAt)
                      : operator.invitation.emailStatus === "failed"
                        ? "Email delivery failed"
                        : "Not confirmed"}
                  </p>
                  <p>
                    <span className="font-bold text-[var(--ink)]">Expires:</span>{" "}
                    {formatDate(operator.invitation.expiresAt)}
                  </p>
                </div>
              ) : operator.status === "accepted" ? (
                <p className="mt-3 text-sm text-[var(--muted)]">
                  {operator.accountStatus !== "active"
                    ? `Account ${operator.accountStatus}`
                    : operator.emailVerifiedAt
                    ? `Email verified ${formatDate(operator.emailVerifiedAt)}`
                    : "Operator account accepted"}
                </p>
              ) : null}

              <div className="mt-4 pt-1">
                {operator.status === "accepted" ? (
                  <ManageLink userId={operator.id} fullName={operator.fullName} />
                ) : operator.invitation ? (
                  <InvitationActions invitation={operator.invitation} />
                ) : (
                  <span className="text-sm text-[var(--muted)]">
                    Invitation details unavailable
                  </span>
                )}
              </div>
            </article>
          ))}
          {sortedRows.length === 0 && (
            <p className="rounded-[18px] bg-[var(--surface-container)] p-4 text-sm leading-6 text-[var(--muted)]">
              {searchTerm || statusFilter !== "all"
                ? "No operators match these search and filter settings."
                : "No operator accounts were found."}
            </p>
          )}
        </div>

        <div className="m3-table-wrap hidden rounded-[18px] lg:block">
          <table className="m3-table min-w-[820px] text-left">
            <thead>
              <tr className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                <th
                  aria-sort={getTableAriaSort("name", sort, direction)}
                  className="px-4 py-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>Operator</span>
                    <TableHeaderSort
                      currentDirection={direction}
                      currentSort={sort}
                      label="operator name"
                      pathname="/dashboard/accounts/operators"
                      query={{ q: searchTerm || undefined, status: statusFilter }}
                      sortKey="name"
                    />
                  </div>
                </th>
                <th
                  aria-sort={getTableAriaSort("role", sort, direction)}
                  className="px-4 py-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>Role</span>
                    <TableHeaderSort
                      currentDirection={direction}
                      currentSort={sort}
                      label="operator role"
                      pathname="/dashboard/accounts/operators"
                      query={{ q: searchTerm || undefined, status: statusFilter }}
                      sortKey="role"
                    />
                  </div>
                </th>
                <th
                  aria-sort={getTableAriaSort("status", sort, direction)}
                  className="px-4 py-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>Invitation status</span>
                    <TableHeaderSort
                      currentDirection={direction}
                      currentSort={sort}
                      label="invitation status"
                      pathname="/dashboard/accounts/operators"
                      query={{ q: searchTerm || undefined, status: statusFilter }}
                      sortKey="status"
                    />
                  </div>
                </th>
                <th className="px-4 py-4">Sent / expires</th>
                <th className="px-4 py-4">Actions</th>
              </tr>
            </thead>
            {sortedRows.length > 0 && (
              <tbody>
                {sortedRows.map((operator) => (
                  <tr className="text-sm text-[var(--ink)]" key={operator.id}>
                    <td className="max-w-0 px-4 py-4">
                      <p className="break-words font-bold">{operator.fullName}</p>
                      {operator.id === session.user.id && <YouBadge />}
                      <p className="mt-1 break-all text-xs text-[var(--muted)]">
                        {operator.email}
                      </p>
                      {operator.phone && (
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {operator.phone}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        {operator.roleList.length > 0 ? (
                          operator.roleList.map((role) => (
                            <StaffRoleBadge
                              key={role.roleKey}
                              roleKey={role.roleKey}
                              roleName={role.roleName}
                            />
                          ))
                        ) : (
                          <span className="text-[var(--muted)]">
                            Role not assigned
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <StatusPill status={operator.status} />
                      {operator.status === "accepted" && (
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {operator.accountStatus === "active"
                              ? "Active operator"
                              : `Account ${operator.accountStatus}`}
                          </p>
                        )}
                    </td>
                    <td className="px-4 py-4 text-xs leading-5 text-[var(--muted)]">
                      {operator.invitation ? (
                        <>
                          <p>
                            <span className="font-bold text-[var(--ink)]">
                              Sent:
                            </span>{" "}
                            {operator.invitation.sentAt
                              ? formatDate(operator.invitation.sentAt)
                              : operator.invitation.emailStatus === "failed"
                                ? "Email delivery failed"
                                : "Not confirmed"}
                          </p>
                          <p className="mt-1">
                            <span className="font-bold text-[var(--ink)]">
                              Expires:
                            </span>{" "}
                            {formatDate(operator.invitation.expiresAt)}
                          </p>
                        </>
                      ) : operator.emailVerifiedAt ? (
                        <span>
                          Verified {formatDate(operator.emailVerifiedAt)}
                        </span>
                      ) : (
                        <span>Accepted operator account</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {operator.status === "accepted" ? (
                        <ManageLink
                          userId={operator.id}
                          fullName={operator.fullName}
                        />
                      ) : operator.invitation ? (
                        <InvitationActions invitation={operator.invitation} />
                      ) : (
                        <span className="text-sm text-[var(--muted)]">
                          Invitation details unavailable
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          {sortedRows.length === 0 && (
            <p className="p-4 text-sm leading-6 text-[var(--muted)]">
              {searchTerm || statusFilter !== "all"
                ? "No operators match these search and filter settings."
                : "No operator accounts were found."}
            </p>
          )}
        </div>
      </section>
    </section>
  );
}
