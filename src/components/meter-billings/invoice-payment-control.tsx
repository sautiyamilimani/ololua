"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { useNotifications } from "@/components/notifications/notification-provider";
import { MaterialIcon } from "@/components/ui/material-icon";
import { OptionalNoteDisclosure } from "@/components/ui/optional-note-disclosure";
import { createIdempotencyKey } from "@/lib/payments/idempotency-key";
import { parseRecordPaymentInput } from "@/lib/payments/input";

type InvoicePaymentControlProps = {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  outstandingAmount: string;
  compact?: boolean;
  dense?: boolean;
};

type InvoicePaymentResult = {
  receiptNumber: string;
  amount: string;
  outstandingAmount: string;
  meterCreditCreated: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMoney(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,10}\.\d{2}$/u.test(value);
}

function getPaymentResult(value: unknown): InvoicePaymentResult | null {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return null;
  }
  const { payment, invoice, meterCreditCreated } = value.data;
  if (
    !isRecord(payment) ||
    typeof payment.receiptNumber !== "string" ||
    !isMoney(payment.amount) ||
    !isRecord(invoice) ||
    !isMoney(invoice.outstandingAmount) ||
    !isMoney(meterCreditCreated)
  ) {
    return null;
  }

  return {
    receiptNumber: payment.receiptNumber,
    amount: payment.amount,
    outstandingAmount: invoice.outstandingAmount,
    meterCreditCreated,
  };
}

function getApiErrorMessage(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  return typeof value.error.message === "string" ? value.error.message : null;
}

function formatKes(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new Error("A payment amount could not be formatted.");
  }
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function InvoicePaymentControl({
  invoiceId,
  invoiceNumber,
  customerName,
  outstandingAmount,
  compact = false,
  dense = false,
}: InvoicePaymentControlProps) {
  const router = useRouter();
  const notifications = useNotifications();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const amountId = useId();
  const externalReferenceId = useId();
  const notesId = useId();

  const [amount, setAmount] = useState(outstandingAmount);
  const [externalReference, setExternalReference] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  function clearRequestKey(): void {
    idempotencyKeyRef.current = null;
  }

  function closeDialog(): void {
    if (!submitting) dialogRef.current?.close();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const paymentInput = parseRecordPaymentInput({
      amount,
      paymentMethod: "mpesa",
      externalReference,
      payerPhone: null,
      notes,
    });
    if (!paymentInput) {
      setFieldError("Enter a positive amount with up to two decimal places.");
      return;
    }

    let idempotencyKey = idempotencyKeyRef.current;
    try {
      idempotencyKey ??= createIdempotencyKey();
      idempotencyKeyRef.current = idempotencyKey;
    } catch (error) {
      setFieldError(
        error instanceof Error
          ? error.message
          : "A secure payment request could not be prepared.",
      );
      return;
    }

    setFieldError(null);
    setSubmitting(true);

    try {
      const response = await fetch(`/api/invoices/${invoiceId}/payments`, {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(paymentInput),
      });

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setFieldError(
          getApiErrorMessage(payload) ??
            "The M-Pesa payment could not be recorded. Check the details and try again.",
        );
        return;
      }

      const result = getPaymentResult(payload);
      if (!result) {
        setFieldError(
          "The payment response could not be verified. Retry the same details or refresh the invoice before continuing.",
        );
        return;
      }

      idempotencyKeyRef.current = null;
      setAmount(result.outstandingAmount);
      setExternalReference("");
      setNotes("");
      dialogRef.current?.close();

      const creditMessage =
        Number(result.meterCreditCreated) > 0
          ? ` ${formatKes(result.meterCreditCreated)} is retained as credit for this meter.`
          : "";
      notifications.success(
        `M-Pesa payment of ${formatKes(result.amount)} recorded. Receipt ${result.receiptNumber}.${creditMessage}`,
      );
      router.refresh();
    } catch {
      setFieldError(
        "Network error while recording payment. Retry the same details to avoid creating a duplicate.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const triggerClassName = dense
    ? "native-press inline-flex min-h-9 items-center justify-center gap-1 rounded-full bg-[#c5e7ff] px-2.5 text-xs font-bold text-[#001e2c] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
    : compact
      ? "native-press inline-flex min-h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-800 px-2 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
      : "native-press inline-flex min-h-10 items-center justify-center rounded-lg bg-teal-800 px-3 py-2 text-xs font-bold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800";

  return (
    <>
      <button
        aria-label={`Record payment for invoice ${invoiceNumber}`}
        className={triggerClassName}
        onClick={() => {
          setFieldError(null);
          dialogRef.current?.showModal();
        }}
        type="button"
      >
        {dense || compact ? (
          <>
            <MaterialIcon name="receipt_long" size={16} />
            {dense ? "Ref" : "Record payment"}
          </>
        ) : (
          "Record payment"
        )}
      </button>

      <dialog
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        className="ololua-confirm-dialog ololua-dialog-wide"
        onCancel={(event) => {
          if (submitting) event.preventDefault();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDialog();
        }}
        ref={dialogRef}
      >
        <form
          aria-busy={submitting}
          className="p-5 sm:p-6"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          <header className="flex items-start justify-between gap-3 border-b border-[var(--line)]/70 pb-4">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-teal-800">
                Invoice payment
              </p>
              <h2
                className="mt-1 text-xl font-extrabold text-[var(--ink)]"
                id={titleId}
              >
                Record payment
              </h2>
              <p className="mt-1 break-words text-sm text-[var(--muted)]">
                {invoiceNumber} · {customerName}
              </p>
            </div>
            <button
              aria-label="Close payment form"
              className="native-press grid size-10 shrink-0 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={submitting}
              onClick={closeDialog}
              type="button"
            >
              <svg
                aria-hidden="true"
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </header>

          <div className="mt-4 rounded-2xl border border-teal-100 bg-teal-50/70 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-teal-800">
              Current balance due
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-teal-950">
              {formatKes(outstandingAmount)}
            </p>
          </div>

          <p
            className="mt-3 text-sm leading-6 text-[var(--muted)]"
            id={descriptionId}
          >
            Record a staff-confirmed M-Pesa payment for this invoice. Any amount
            above the balance will be kept as credit for this meter assignment.
          </p>

          <div className="mt-4 space-y-3.5">
            <div>
              <label
                className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                htmlFor={amountId}
              >
                M-Pesa amount received (KES)
              </label>
              <input
                autoComplete="off"
                autoFocus
                className="mt-1 block min-h-12 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-base tabular-nums text-[var(--ink)] focus:border-teal-700 focus:outline-none focus:ring-4 focus:ring-teal-700/15 disabled:cursor-not-allowed disabled:bg-[var(--tint)]/50 sm:text-sm"
                disabled={submitting}
                id={amountId}
                inputMode="decimal"
                onChange={(event) => {
                  setAmount(event.target.value);
                  clearRequestKey();
                  setFieldError(null);
                }}
                required
                value={amount}
              />
            </div>

            <div>
              <label
                className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                htmlFor={externalReferenceId}
              >
                M-Pesa transaction reference (optional)
              </label>
              <input
                autoComplete="off"
                className="mt-1 block min-h-12 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--ink)] focus:border-teal-700 focus:outline-none focus:ring-4 focus:ring-teal-700/15 disabled:cursor-not-allowed disabled:bg-[var(--tint)]/50 sm:text-sm"
                disabled={submitting}
                id={externalReferenceId}
                maxLength={100}
                onChange={(event) => {
                  setExternalReference(event.target.value);
                  clearRequestKey();
                  setFieldError(null);
                }}
                value={externalReference}
              />
            </div>

            <OptionalNoteDisclosure>
              <label
                className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                htmlFor={notesId}
              >
                Optional note
              </label>
              <textarea
                className="mt-1 block min-h-24 w-full resize-y rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--ink)] focus:border-teal-700 focus:outline-none focus:ring-4 focus:ring-teal-700/15 disabled:cursor-not-allowed disabled:bg-[var(--tint)]/50 sm:text-sm"
                disabled={submitting}
                id={notesId}
                onChange={(event) => {
                  setNotes(event.target.value);
                  clearRequestKey();
                  setFieldError(null);
                }}
                value={notes}
              />
            </OptionalNoteDisclosure>
          </div>

          {fieldError && (
            <p
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm leading-5 text-red-800"
              role="alert"
            >
              {fieldError}
            </p>
          )}

          {submitting && (
            <p
              aria-live="polite"
              className="mt-3 text-sm font-medium text-teal-900"
              role="status"
            >
              Recording payment…
            </p>
          )}

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              className="native-press min-h-11 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-bold text-[var(--ink)] hover:bg-[var(--tint)] disabled:cursor-not-allowed disabled:opacity-60"
              disabled={submitting}
              onClick={closeDialog}
              type="button"
            >
              Cancel
            </button>
            <button
              className="native-press min-h-11 rounded-full bg-teal-800 px-5 text-sm font-bold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={submitting}
              type="submit"
            >
              {submitting ? "Recording payment…" : "Record payment"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
