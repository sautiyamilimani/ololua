"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { useNotifications } from "@/components/notifications/notification-provider";

type MeterReadingCorrectionFormProps = {
  readingId: string;
  currentReading: string;
};

function createIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `correction-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getErrorMessage(payload: unknown): string | null {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("error" in payload) ||
    typeof payload.error !== "object" ||
    payload.error === null ||
    !("message" in payload.error)
  ) {
    return null;
  }
  return typeof payload.error.message === "string"
    ? payload.error.message
    : null;
}

function getBalanceAdjustment(payload: unknown): string | null {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("data" in payload) ||
    typeof payload.data !== "object" ||
    payload.data === null ||
    !("balanceAdjustment" in payload.data)
  ) {
    return null;
  }
  return typeof payload.data.balanceAdjustment === "string"
    ? payload.data.balanceAdjustment
    : null;
}

export function MeterReadingCorrectionForm({
  readingId,
  currentReading,
}: MeterReadingCorrectionFormProps) {
  const router = useRouter();
  const notifications = useNotifications();
  const { confirm, dialog: confirmationDialog } = useConfirmationDialog();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [correctedReading, setCorrectedReading] = useState(currentReading);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  function openForm(): void {
    setCorrectedReading(currentReading);
    setReason("");
    setError(null);
    idempotencyKeyRef.current = null;
    setIsOpen(true);
  }

  function closeForm(): void {
    if (!submitting) setIsOpen(false);
  }

  function getAdjustmentMessage(amount: string | null): string {
    const numeric = amount === null ? Number.NaN : Number(amount);
    if (!Number.isFinite(numeric) || numeric === 0) {
      return "No net account balance change.";
    }
    const value = new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency: "KES",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Math.abs(numeric));
    return numeric > 0
      ? `${value} additional amount owed.`
      : `${value} credit carried forward.`;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const confirmed = await confirm({
      title: "Apply this reading correction?",
      description:
        "The net amounts on this invoice and the following invoice will be recalculated. Original invoices will remain unchanged, and the customer will receive a portal notice.",
      confirmLabel: "Apply correction",
      tone: "primary",
    });
    if (!confirmed) return;

    setError(null);
    setSubmitting(true);
    const idempotencyKey =
      idempotencyKeyRef.current ?? createIdempotencyKey();
    idempotencyKeyRef.current = idempotencyKey;

    try {
      const response = await fetch(
        `/api/meter-readings/${encodeURIComponent(readingId)}/correction`,
        {
          method: "PATCH",
          cache: "no-store",
          credentials: "same-origin",
          referrerPolicy: "no-referrer",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Protection": "1",
          },
          body: JSON.stringify({
            currentReading: correctedReading.trim(),
            reason: reason.trim(),
            idempotencyKey,
          }),
        },
      );
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(
          getErrorMessage(payload) ??
            "The meter reading could not be corrected.",
        );
        return;
      }

      const adjustment = getBalanceAdjustment(payload);
      notifications.success(
        `Meter reading corrected. ${getAdjustmentMessage(adjustment)}`,
      );
      idempotencyKeyRef.current = null;
      setIsOpen(false);
      router.refresh();
    } catch {
      setError(
        "Network error while correcting the reading. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        className="native-press min-h-10 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-bold text-[var(--blue)] hover:bg-[var(--tint)]"
        onClick={openForm}
        type="button"
      >
        Correct reading
      </button>
      <dialog
        aria-labelledby={titleId}
        className="ololua-confirm-dialog ololua-dialog-wide"
        onClick={(event) => {
          if (event.target === event.currentTarget) closeForm();
        }}
        onClose={() => setIsOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeForm();
          }
        }}
        ref={dialogRef}
      >
        <form className="space-y-4 p-5 sm:p-6" onSubmit={handleSubmit}>
          <div className="flex items-start justify-between gap-3 border-b border-[var(--line)]/70 pb-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--blue)]">
                Admin / superadmin correction
              </p>
              <h2
                className="mt-1 text-xl font-extrabold text-[var(--ink)]"
                id={titleId}
              >
                Correct meter reading
              </h2>
            </div>
            <button
              aria-label="Close correction form"
              className="native-press flex size-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--tint)]"
              disabled={submitting}
              onClick={closeForm}
              type="button"
            >
              Close
            </button>
          </div>

          <p className="text-sm leading-6 text-[var(--muted)]">
            A verified customer email receives a queued notice when email
            delivery is enabled. Otherwise, the portal notice is still saved.
          </p>

          <div>
            <label
              className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
              htmlFor={`corrected-reading-${readingId}`}
            >
              Corrected reading (m³)
            </label>
            <input
              autoComplete="off"
              className="mt-1 block min-h-12 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 font-mono text-base tabular-nums text-[var(--ink)] sm:text-sm"
              id={`corrected-reading-${readingId}`}
              inputMode="decimal"
              onChange={(event) => {
                setCorrectedReading(event.target.value);
                idempotencyKeyRef.current = null;
              }}
              required
              value={correctedReading}
            />
          </div>

          <div>
            <label
              className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
              htmlFor={`correction-reason-${readingId}`}
            >
              Reason for correction
            </label>
            <textarea
              className="mt-1 block min-h-20 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-base text-[var(--ink)] sm:text-sm"
              id={`correction-reason-${readingId}`}
              maxLength={500}
              onChange={(event) => {
                setReason(event.target.value);
                idempotencyKeyRef.current = null;
              }}
              required
              rows={3}
              value={reason}
            />
          </div>

          {error && (
            <p
              className="rounded-xl border border-[var(--err)]/25 bg-[var(--err-bg)] px-3.5 py-2 text-sm font-medium text-[var(--err)]"
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--line)]/70 pt-4">
            <button
              className="native-press min-h-11 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-bold text-[var(--ink)] hover:bg-[var(--tint)]"
              disabled={submitting}
              onClick={closeForm}
              type="button"
            >
              Cancel
            </button>
            <button
              className="native-press min-h-11 rounded-full bg-[linear-gradient(135deg,var(--blue),var(--teal))] px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
              disabled={submitting}
              type="submit"
            >
              {submitting ? "Applying…" : "Review correction"}
            </button>
          </div>
        </form>
      </dialog>
      {confirmationDialog}
    </>
  );
}
