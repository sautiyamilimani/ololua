"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  CustomerInvitationFlow,
  type CustomerInvitationOption,
} from "@/components/auth/customer-invitation-flow";
import { useNotifications } from "@/components/notifications/notification-provider";
import { OptionalNoteDisclosure } from "@/components/ui/optional-note-disclosure";

type CustomerFormValues = {
  customerType: "individual" | "business";
  fullName: string;
  phone: string;
  email: string;
  notes: string;
};

const INITIAL_VALUES: CustomerFormValues = {
  customerType: "individual",
  fullName: "",
  phone: "",
  email: "",
  notes: "",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorMessage(payload: unknown): string {
  if (!isRecord(payload) || !isRecord(payload.error)) {
    return "We could not verify the response. Please try again.";
  }
  const code = payload.error.code;
  if (code === "UNAUTHENTICATED") {
    return "Your session has expired. Sign in again.";
  }
  if (code === "FORBIDDEN") {
    return "You do not have permission to manage customers.";
  }
  if (code === "CUSTOMER_CONFLICT") {
    return "A customer with that email already exists or the email is still restricted.";
  }
  if (code === "CSRF_FAILED") {
    return "For your security, reload this page and try again.";
  }
  if (code === "VALIDATION_ERROR") {
    return "Check the required fields and try again.";
  }
  return "The customer could not be saved.";
}

async function readPayload(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function CustomerCreateForm({
  canInviteCustomers,
  redirectOnSuccess = false,
}: {
  canInviteCustomers: boolean;
  redirectOnSuccess?: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<CustomerFormValues>(INITIAL_VALUES);
  const [inviteAfterCreate, setInviteAfterCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [invitationCustomer, setInvitationCustomer] =
    useState<CustomerInvitationOption | null>(null);
  const notifications = useNotifications();
  const validEmail = EMAIL_PATTERN.test(values.email.trim());
  const fieldClass =
    "block min-h-12 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--ink)] shadow-sm outline-none transition placeholder:text-[var(--muted)] focus:border-[var(--blue)] focus:ring-4 focus:ring-[var(--blue)]/15";

  function updateField<Field extends keyof CustomerFormValues>(
    field: Field,
    value: CustomerFormValues[Field],
  ) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    if (inviteAfterCreate && (!canInviteCustomers || !validEmail)) {
      notifications.error("Enter a valid email address before sending an invite.");
      return;
    }

    setSubmitting(true);

    try {
      const email = values.email.trim().toLowerCase() || null;
      const response = await fetch("/api/customers", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify({
          customerType: values.customerType,
          fullName: values.fullName,
          phone: values.phone,
          email,
          notes: values.notes.trim() || null,
        }),
      });
      const payload = await readPayload(response);

      if (!response.ok) {
        notifications.error(getErrorMessage(payload));
        return;
      }

      if (
        !isRecord(payload) ||
        payload.success !== true ||
        !isRecord(payload.data) ||
        !isRecord(payload.data.customer) ||
        typeof payload.data.customer.id !== "string" ||
        typeof payload.data.customer.customerNumber !== "string"
      ) {
        notifications.error(
          "The customer may have been created, but we could not confirm the response. Check the customer list before trying again.",
        );
        return;
      }

      const customer = {
        id: payload.data.customer.id,
        customerNumber: payload.data.customer.customerNumber,
        fullName: values.fullName.trim(),
        email,
      };

      if (inviteAfterCreate && canInviteCustomers) {
        if (!customer.email) {
          notifications.error("Enter a valid email address before sending an invite.");
          return;
        }
        setInvitationCustomer({ ...customer, email: customer.email });
        router.refresh();
        return;
      }

      notifications.success("Customer created successfully.");
      setValues(INITIAL_VALUES);
      setInviteAfterCreate(false);
      if (redirectOnSuccess) {
        router.push(`/dashboard/accounts/customers/${customer.id}`);
      } else {
        router.refresh();
      }
    } catch {
      notifications.error(
        "We could not confirm whether the customer was created. Check the customer list before trying again.",
        true,
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (invitationCustomer) {
    return (
      <CustomerInvitationFlow
        autoStart
        customers={[invitationCustomer]}
        initialCustomerId={invitationCustomer.id}
      />
    );
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
            htmlFor="fullName"
          >
            Full name
          </label>
          <input
            autoComplete="name"
            className={fieldClass}
            id="fullName"
            maxLength={150}
            onChange={(event) => updateField("fullName", event.currentTarget.value)}
            required
            value={values.fullName}
          />
        </div>

        <div>
          <label
            className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
            htmlFor="customerType"
          >
            Customer type
          </label>
          <select
            className={fieldClass}
            id="customerType"
            onChange={(event) =>
              updateField(
                "customerType",
                event.currentTarget.value === "business"
                  ? "business"
                  : "individual",
              )
            }
            value={values.customerType}
          >
            <option value="individual">Individual</option>
            <option value="business">Business</option>
          </select>
        </div>

        <div>
          <label
            className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
            htmlFor="phone"
          >
            Phone number
          </label>
          <input
            autoComplete="tel"
            className={fieldClass}
            id="phone"
            maxLength={20}
            onChange={(event) => updateField("phone", event.currentTarget.value)}
            required
            value={values.phone}
          />
        </div>

        <div className="sm:col-span-2">
          <label
            className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
            htmlFor="email"
          >
            Email address <span className="font-medium text-[var(--muted)]">(optional)</span>
          </label>
          <input
            aria-describedby="customer-email-help"
            autoComplete="email"
            className={fieldClass}
            id="email"
            maxLength={254}
            onChange={(event) => {
              const email = event.currentTarget.value;
              const nextEmailIsValid = EMAIL_PATTERN.test(email.trim());
              updateField("email", email);
              if (!nextEmailIsValid) {
                setInviteAfterCreate(false);
              } else if (!validEmail && canInviteCustomers) {
                setInviteAfterCreate(true);
              }
            }}
            type="email"
            value={values.email}
          />
          <p
            className="mt-1.5 text-sm leading-5 text-[var(--muted)]"
            id="customer-email-help"
          >
            Customers can be created without portal credentials. Add an email
            only when one is available.
          </p>
        </div>
      </div>

      {canInviteCustomers && (
        <label
          className={`flex items-start gap-3 rounded-[20px] border p-4 transition ${
            validEmail
              ? "border-[var(--line)] bg-[var(--tint)]"
              : "border-[var(--line)] bg-[var(--paper)]"
          }`}
        >
          <input
            aria-describedby="customer-invite-help"
            checked={inviteAfterCreate}
            className="mt-1 size-5 accent-[var(--blue)]"
            disabled={!validEmail}
            onChange={(event) => setInviteAfterCreate(event.currentTarget.checked)}
            type="checkbox"
          />
          <span>
            <span className="block text-sm font-bold text-[var(--ink)]">
              Send portal activation link
            </span>
            <span
              className="mt-1 block text-sm leading-5 text-[var(--muted)]"
              id="customer-invite-help"
            >
              {validEmail
                ? "The customer can verify this email and set a password from the invitation. Delivery may be queued."
                : "Enter a valid email address to enable this option."}
            </span>
          </span>
        </label>
      )}

      <OptionalNoteDisclosure>
        <label
          className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
          htmlFor="notes"
        >
          Note
        </label>
        <textarea
          className="block min-h-28 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-[var(--ink)] outline-none focus:border-[var(--blue)] focus:ring-4 focus:ring-[var(--blue)]/15"
          id="notes"
          onChange={(event) => updateField("notes", event.currentTarget.value)}
          value={values.notes}
        />
      </OptionalNoteDisclosure>

      <button
        className="native-press min-h-12 w-full rounded-full bg-[var(--blue)] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        disabled={submitting}
        type="submit"
      >
        {submitting
          ? "Creating customer..."
          : inviteAfterCreate
            ? "Create customer and send invite"
            : "Create customer"}
      </button>
    </form>
  );
}
