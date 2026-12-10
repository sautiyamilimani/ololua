"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { useNotifications } from "@/components/notifications/notification-provider";

export type InvitationListItem = {
  id: string;
  fullName: string;
  email: string;
  accountType: string;
  customerId: string | null;
  roleKey: string;
  roleName: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  createdAt: string;
  expiresAt: string;
  emailStatus: "queued" | "sending" | "sent" | "failed" | null;
  sentAt: string | null;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorCode(payload: unknown): string | null {
  if (!isRecord(payload) || !isRecord(payload.error)) return null;
  return typeof payload.error.code === "string" ? payload.error.code : null;
}

function getErrorMessage(code: string | null): string {
  if (code === "CUSTOMER_EMAIL_REQUIRED") {
    return "Add an email address to the customer before sending an invitation.";
  }
  if (code === "INVITATION_CONFLICT") {
    return "The account already has an active portal account or invitation.";
  }
  if (code === "FORBIDDEN") {
    return "You do not have permission to manage this invitation.";
  }
  return "The invitation could not be resent. Check the account list before retrying.";
}

export function InvitationActions({
  invitation,
  canRevoke = true,
}: {
  invitation: InvitationListItem;
  canRevoke?: boolean;
}) {
  const router = useRouter();
  const notifications = useNotifications();
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirmationDialog();
  const isExpired = invitation.status === "expired";

  async function resend(): Promise<void> {
    if (busy) return;
    let requestBody: Record<string, string>;

    if (invitation.accountType === "customer" && invitation.customerId) {
      requestBody = {
        accountType: "customer",
        customerId: invitation.customerId,
      };
    } else if (invitation.accountType === "staff") {
      requestBody = {
        accountType: "staff",
        email: invitation.email,
        fullName: invitation.fullName,
        roleKey: invitation.roleKey,
      };
    } else {
      notifications.error(
        "This invitation cannot be resent because its target is unavailable.",
      );
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/invitations", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify(requestBody),
      });
      if (!response.ok) {
        notifications.error(
          getErrorMessage(getErrorCode(await response.json().catch(() => null))),
        );
        return;
      }

      notifications.success("A new invitation was created and queued for email.");
      router.refresh();
    } catch {
      notifications.error(
        "We could not confirm whether the invitation was resent. Check the account list before retrying.",
        true,
      );
    } finally {
      setBusy(false);
    }
  }

  async function revoke(): Promise<void> {
    if (busy) return;
    const confirmed = await confirm({
      title: isExpired ? "Remove this expired invite?" : "Revoke this invitation?",
      description:       isExpired
        ? `Remove the expired invitation for ${invitation.email} from the active account list. The user and invitation history will be retained.`
        : `The invitation for ${invitation.email} will no longer be valid.`,
      confirmLabel: isExpired ? "Remove invite" : "Revoke invitation",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const response = await fetch(
        `/api/auth/invitations/${invitation.id}/revoke`,
        {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "X-CSRF-Protection": "1" },
        },
      );
      const payload = await response.json().catch(() => null);
      if (
        !response.ok ||
        !isRecord(payload) ||
        payload.success !== true ||
        !isRecord(payload.data) ||
        payload.data.revoked !== true
      ) {
        notifications.error("The invitation could not be removed.");
        return;
      }

      notifications.success(
        isExpired
          ? "Expired invitation archived. Account and invitation history were retained."
          : "Invitation revoked.",
      );
      router.refresh();
    } catch {
      notifications.error(
        "We could not confirm whether the invitation was removed. Check the account list before retrying.",
        true,
      );
    } finally {
      setBusy(false);
    }
  }

  if (invitation.status !== "pending" && !isExpired) {
    return <span className="text-sm text-[var(--muted)]">No action needed</span>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button
        aria-label={`${isExpired ? "Resend invite" : "Resend"} to ${invitation.email}`}
        className="native-press min-h-10 rounded-full bg-[var(--tint)] px-4 py-2 text-sm font-bold text-[var(--blue)] transition hover:bg-[var(--info-bg)] disabled:cursor-not-allowed disabled:opacity-60"
        disabled={busy}
        onClick={() => void resend()}
        type="button"
      >
        {busy ? "Working..." : isExpired ? "Resend Invite" : "Resend"}
      </button>
      {canRevoke && (
        <button
          aria-label={`${isExpired ? "Remove expired invite" : "Revoke invite"} for ${invitation.email}`}
          className="native-press min-h-10 rounded-full border border-[var(--err)]/25 bg-[var(--err-bg)] px-4 py-2 text-sm font-bold text-[var(--err)] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={busy}
          onClick={() => void revoke()}
          type="button"
        >
          {isExpired ? "Remove" : "Revoke"}
        </button>
      )}
      {dialog}
    </div>
  );
}

export function ManageInvitations({
  invitations,
}: {
  invitations: InvitationListItem[];
}) {
  const router = useRouter();
  const notifications = useNotifications();
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirmationDialog();

  async function revoke(invitation: InvitationListItem): Promise<void> {
    const confirmed = await confirm({
      title: "Revoke this invitation?",
      description: `The invitation for ${invitation.email} will no longer be valid.`,
      confirmLabel: "Revoke invitation",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusyId(invitation.id);

    let response: Response;
    try {
      response = await fetch(
        `/api/auth/invitations/${invitation.id}/revoke`,
        {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "X-CSRF-Protection": "1" },
        },
      );
    } catch {
      notifications.error("We could not reach the service. Please try again.", true);
      setBusyId(null);
      return;
    }

    if (!response.ok) {
      notifications.error("The invitation could not be revoked.");
    } else {
      notifications.success("Invitation revoked.");
      router.refresh();
    }
    setBusyId(null);
  }

  async function resend(invitation: InvitationListItem): Promise<void> {
    let requestBody: Record<string, string>;

    if (invitation.accountType === "customer" && invitation.customerId) {
      requestBody = {
        accountType: "customer",
        customerId: invitation.customerId,
      };
    } else if (invitation.accountType === "staff") {
      requestBody = {
        accountType: "staff",
        email: invitation.email,
        fullName: invitation.fullName,
        roleKey: invitation.roleKey,
      };
    } else {
      notifications.error(
        "This invitation cannot be resent because its target is unavailable.",
      );
      return;
    }

    setBusyId(invitation.id);

    let response: Response;
    try {
      response = await fetch("/api/auth/invitations", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify(requestBody),
      });
    } catch {
      notifications.error("We could not reach the service. Please try again.", true);
      setBusyId(null);
      return;
    }

    if (!response.ok) {
      notifications.error("The invitation could not be resent.");
    } else {
      notifications.success("A new invitation was created and queued for email.");
      router.refresh();
    }
    setBusyId(null);
  }

  return (
    <div>
      {invitations.length === 0 ? (
        <p className="text-sm leading-6 text-slate-600">
          No invitations have been issued.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-3 py-3">User</th>
                <th className="px-3 py-3">Role</th>
                <th className="px-3 py-3">Invitation</th>
                <th className="px-3 py-3">Email</th>
                <th className="px-3 py-3">Expires</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((invitation) => (
                <tr className="border-b border-slate-100 text-sm text-slate-700" key={invitation.id}>
                  <td className="px-3 py-4">
                    <p className="font-semibold text-slate-950">{invitation.fullName}</p>
                    <p className="mt-1 text-slate-500">{invitation.email}</p>
                  </td>
                  <td className="px-3 py-4">{invitation.roleName}</td>
                  <td className="px-3 py-4">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold capitalize">
                      {invitation.status}
                    </span>
                  </td>
                  <td className="px-3 py-4">
                    {invitation.emailStatus ? (
                      <span className="capitalize">{invitation.emailStatus}</span>
                    ) : (
                      <span className="text-slate-400">Not recorded</span>
                    )}
                    {invitation.sentAt && (
                      <p className="mt-1 text-xs text-slate-500">
                        {formatDate(invitation.sentAt)}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-4">{formatDate(invitation.expiresAt)}</td>
                  <td className="px-3 py-4">
                    {invitation.status === "pending" ? (
                      <div className="flex gap-2">
                        <button
                          className="min-h-9 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                          disabled={busyId !== null}
                          onClick={() => void resend(invitation)}
                          type="button"
                        >
                          Resend
                        </button>
                        <button
                          className="min-h-9 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                          disabled={busyId !== null}
                          onClick={() => void revoke(invitation)}
                          type="button"
                        >
                          Revoke
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog}
    </div>
  );
}
