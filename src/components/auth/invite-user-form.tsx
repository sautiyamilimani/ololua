"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useNotifications } from "@/components/notifications/notification-provider";

type InviteUserFormState =
  | { kind: "idle" }
  | { kind: "submitting" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorCode(payload: unknown): string | null {
  if (!isRecord(payload) || !isRecord(payload.error)) {
    return null;
  }

  return typeof payload.error.code === "string" ? payload.error.code : null;
}

function getErrorMessage(code: string | null): string {
  if (code === "VALIDATION_ERROR") {
    return "Enter a valid name, email address, and role.";
  }
  if (code === "FORBIDDEN") {
    return "You do not have permission to invite staff accounts.";
  }
  if (code === "INVITATION_CONFLICT") {
    return "This person already has an account or a pending invitation.";
  }
  if (code === "CSRF_FAILED") {
    return "For your security, reload this page and try again.";
  }
  if (code === "INTERNAL_ERROR") {
    return "We could not issue the invitation. Please try again later.";
  }
  return "We could not verify the response. Please try again.";
}

function getEmailSent(payload: unknown): boolean {
  if (
    !isRecord(payload) ||
    payload.success !== true ||
    !isRecord(payload.data)
  ) {
    return false;
  }

  return payload.data.emailSent === true;
}

export function InviteUserForm() {
  const router = useRouter();
  const notifications = useNotifications();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [roleKey, setRoleKey] = useState("meter_reader");
  const [state, setState] = useState<InviteUserFormState>({ kind: "idle" });

  function showError(message: string, persistent = false): void {
    setState({ kind: "idle" });
    notifications.error(message, persistent);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (state.kind === "submitting") {
      return;
    }

    setState({ kind: "submitting" });

    let response: Response;

    try {
      response = await fetch("/api/auth/invitations", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify({
          accountType: "staff",
          email,
          fullName,
          roleKey,
        }),
      });
    } catch {
      showError(
        "We could not reach the service. Check your connection and try again.",
        true,
      );
      return;
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch {
      showError("We could not verify the response. Please try again.");
      return;
    }

    if (!response.ok) {
      showError(getErrorMessage(getErrorCode(payload)));
      return;
    }

    setFullName("");
    setEmail("");
    setRoleKey("meter_reader");
    setState({ kind: "idle" });
    notifications.success(
      getEmailSent(payload)
        ? "The staff invitation was created and the email was sent."
        : "The staff invitation was created and queued for email.",
    );
    router.refresh();
  }

  const fieldClass =
    "block min-h-12 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--ink)] shadow-sm outline-none transition focus:border-[var(--blue)] focus:ring-4 focus:ring-[var(--blue)]/15";

  return (
    <form
      action="/api/auth/invitations"
      className="space-y-4"
      method="post"
      onSubmit={handleSubmit}
    >
      <div>
        <label className="mb-1.5 block text-sm font-semibold text-[var(--ink)]" htmlFor="fullName">
          Full name
        </label>
        <input
          autoComplete="name"
          className={fieldClass}
          id="fullName"
          maxLength={150}
          name="fullName"
          onChange={(event) => setFullName(event.currentTarget.value)}
          required
          type="text"
          value={fullName}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-semibold text-[var(--ink)]" htmlFor="email">
          Email address
        </label>
        <input
          autoComplete="email"
          className={fieldClass}
          id="email"
          maxLength={254}
          name="email"
          onChange={(event) => setEmail(event.currentTarget.value)}
          required
          type="email"
          value={email}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-semibold text-[var(--ink)]" htmlFor="role">
          Staff role
        </label>
        <select
          className={fieldClass}
          id="role"
          name="role"
          onChange={(event) => setRoleKey(event.currentTarget.value)}
          value={roleKey}
        >
          <option value="meter_reader">Meter Reader</option>
          <option value="billing_officer">Billing Officer</option>
          <option value="admin">Administrator</option>
        </select>
      </div>

      <button
        className="native-press min-h-12 w-full rounded-full bg-[var(--blue)] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={state.kind === "submitting"}
        type="submit"
      >
        {state.kind === "submitting" ? "Sending invitation..." : "Invite staff user"}
      </button>
    </form>
  );
}
