"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useNotifications } from "@/components/notifications/notification-provider";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorMessage(payload: unknown): string {
  if (!isRecord(payload) || !isRecord(payload.error)) {
    return "The invitation could not be verified. Check the customer list before retrying.";
  }
  switch (payload.error.code) {
    case "CUSTOMER_EMAIL_REQUIRED":
      return "Add a valid email address to this customer before sending an invite.";
    case "INVITATION_CONFLICT":
      return "This customer already has a portal account or pending invitation.";
    case "FORBIDDEN":
      return "You do not have permission to invite customer accounts.";
    case "NOT_FOUND":
      return "This customer is no longer available. Reload and try again.";
    case "CSRF_FAILED":
      return "For your security, reload this page and try again.";
    case "UNAUTHENTICATED":
      return "Your session has expired. Sign in again.";
    default:
      return "The invitation could not be created. Check the customer list before retrying.";
  }
}

export function CustomerRowInviteAction({
  customerId,
  email,
}: {
  customerId: string;
  email: string | null;
}) {
  const router = useRouter();
  const notifications = useNotifications();
  const [submitting, setSubmitting] = useState(false);

  async function sendInvitation(): Promise<void> {
    if (submitting || !email) return;
    setSubmitting(true);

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
        body: JSON.stringify({
          accountType: "customer",
          customerId,
        }),
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        notifications.error(
          "The invitation response could not be verified. Check the customer list before retrying.",
        );
        return;
      }

      if (!response.ok) {
        notifications.error(getErrorMessage(payload));
        return;
      }

      if (
        !isRecord(payload) ||
        payload.success !== true ||
        !isRecord(payload.data) ||
        payload.data.emailQueued !== true ||
        typeof payload.data.emailSendingEnabled !== "boolean"
      ) {
        notifications.error(
          "The invitation may have been created, but the response was incomplete. Check the customer list before retrying.",
        );
        return;
      }

      notifications.success(
        payload.data.emailSendingEnabled
          ? "The invitation is pending acceptance. Email delivery is handled by the configured outbox."
          : "The invitation is pending, but automatic email delivery is disabled. The message remains queued.",
      );
      router.refresh();
    } catch {
      notifications.error(
        "We could not confirm whether the invitation was created. Check the customer list before retrying.",
        true,
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <button
      aria-label={
        email ? "Send customer portal invite" : "Add email before sending invite"
      }
      className="native-press min-h-10 rounded-full border border-[var(--line)] bg-[var(--tint)] px-4 py-2 text-sm font-bold text-[var(--blue)] transition hover:bg-[var(--info-bg)] disabled:cursor-not-allowed disabled:opacity-55"
      disabled={submitting || !email}
      onClick={() => void sendInvitation()}
      title={!email ? "Add a customer email address before sending an invite." : undefined}
      type="button"
    >
      {submitting ? "Sending..." : "Send Invite"}
    </button>
  );
}
