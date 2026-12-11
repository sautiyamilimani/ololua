"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { useNotifications } from "@/components/notifications/notification-provider";
import { MaterialIcon } from "@/components/ui/material-icon";
import { createIdempotencyKey } from "@/lib/payments/idempotency-key";
import { parseStkPushInput } from "@/lib/payments/stk-push-input";

type InvoiceStkPushControlProps = {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string | null | undefined;
  outstandingAmount: string;
  stkPaymentCanBeQueried?: boolean;
  stkPaymentFailureMessage?: string | null;
  stkPaymentId?: string | null;
  stkPaymentStatus?: string | null;
  compact?: boolean;
  dense?: boolean;
};

type StkPushRequestResult = {
  paymentId: string;
  status: "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";
  amount: string;
  phoneNumber: string;
  outstandingAmount: string;
};

type StkPushStatusResult = {
  status: "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";
  providerStatus: "COMPLETED" | "FAILED" | null;
  failureMessage: string | null;
};

type StkAttemptProgress = {
  paymentId: string | null;
  status: "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";
  amount: string;
  phoneNumber: string;
  failureMessage?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMoney(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,10}\.\d{2}$/u.test(value);
}

function getStkPushResult(value: unknown): StkPushRequestResult | null {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return null;
  }
  const { payment, invoice } = value.data;
  if (
    !isRecord(payment) ||
    typeof payment.id !== "string" ||
    (payment.status !== "PENDING" &&
      payment.status !== "COMPLETED" &&
      payment.status !== "FAILED" &&
      payment.status !== "REVERSED") ||
    typeof payment.amount !== "string" ||
    !/^\d+$/u.test(payment.amount) ||
    typeof payment.phoneNumber !== "string" ||
    !/^254[17]\d{8}$/u.test(payment.phoneNumber) ||
    !isRecord(invoice) ||
    !isMoney(invoice.outstandingAmount)
  ) {
    return null;
  }

  return {
    paymentId: payment.id,
    status: payment.status,
    amount: payment.amount,
    phoneNumber: payment.phoneNumber,
    outstandingAmount: invoice.outstandingAmount,
  };
}

function getApiError(value: unknown): { code: string; message: string } | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  if (
    typeof value.error.code !== "string" ||
    typeof value.error.message !== "string"
  ) {
    return null;
  }
  return { code: value.error.code, message: value.error.message };
}

function getStkPushStatusResult(value: unknown): StkPushStatusResult | null {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return null;
  }
  const { payment, providerStatus } = value.data;
  const failureMessage = value.data.failureMessage;
  if (
    !isRecord(payment) ||
    (payment.status !== "PENDING" &&
      payment.status !== "COMPLETED" &&
      payment.status !== "FAILED" &&
      payment.status !== "REVERSED") ||
    (providerStatus !== null &&
      providerStatus !== "COMPLETED" &&
      providerStatus !== "FAILED") ||
    (failureMessage !== null && typeof failureMessage !== "string")
  ) {
    return null;
  }
  return { status: payment.status, providerStatus, failureMessage };
}

function getInitialAmount(outstandingAmount: string): string {
  const match = /^(\d+)\.(\d{2})$/u.exec(outstandingAmount);
  return match?.[2] === "00" ? match[1] : outstandingAmount;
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

function StkWaveIndicator() {
  return (
    <span aria-hidden="true" className="stk-loading-wave">
      {[0, 1, 2, 3, 4].map((bar) => (
        <span key={bar} style={{ animationDelay: `${bar * 90}ms` }} />
      ))}
    </span>
  );
}

export function InvoiceStkPushControl({
  invoiceId,
  invoiceNumber,
  customerName,
  customerPhone,
  outstandingAmount,
  stkPaymentCanBeQueried = false,
  stkPaymentFailureMessage,
  stkPaymentId,
  stkPaymentStatus,
  compact = false,
  dense = false,
}: InvoiceStkPushControlProps) {
  const router = useRouter();
  const notifications = useNotifications();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const amountId = useId();
  const phoneId = useId();

  const [amount, setAmount] = useState(() =>
    getInitialAmount(outstandingAmount),
  );
  const [phoneNumber, setPhoneNumber] = useState(customerPhone ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [attemptProgress, setAttemptProgress] =
    useState<StkAttemptProgress | null>(null);
  const statusCheckPaymentId =
    attemptProgress?.status === "PENDING" && attemptProgress.paymentId
      ? attemptProgress.paymentId
      : stkPaymentCanBeQueried
        ? stkPaymentId ?? null
        : null;

  function openDialog(): void {
    setFieldError(null);
    setAttemptProgress(null);
    idempotencyKeyRef.current = null;
    dialogRef.current?.showModal();
  }

  function closeDialog(): void {
    if (!submitting) dialogRef.current?.close();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const requestInput = parseStkPushInput({ amount, phoneNumber });
    if (!requestInput) {
      setFieldError(
        "Enter a whole amount from KES 1 to 150,000 and a valid Kenyan mobile number.",
      );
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
      const response = await fetch(`/api/invoices/${invoiceId}/stk-push`, {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(requestInput),
      });

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const apiError = getApiError(payload);
        if (apiError?.code === "PAYMENT_PROVIDER_REJECTED") {
          idempotencyKeyRef.current = null;
          setAttemptProgress({
            paymentId: null,
            status: "FAILED",
            amount: requestInput.amount,
            phoneNumber: requestInput.phoneNumber,
            failureMessage:
              apiError.message ||
              "M-Pesa did not accept the payment prompt. You can retry it now.",
          });
          setFieldError(null);
          router.refresh();
          return;
        }
        setFieldError(
          apiError?.message ??
            "The M-Pesa prompt could not be verified. Retry the same details to avoid creating a duplicate.",
        );
        return;
      }

      const result = getStkPushResult(payload);
      if (!result) {
        setFieldError(
          "The prompt response could not be verified. Retry the same details or refresh the invoice before continuing.",
        );
        return;
      }

      idempotencyKeyRef.current = null;
      setAmount(getInitialAmount(result.outstandingAmount));
      setAttemptProgress({
        paymentId: result.paymentId,
        status: result.status,
        amount: result.amount,
        phoneNumber: result.phoneNumber,
        failureMessage:
          result.status === "FAILED"
            ? "The M-Pesa prompt failed. You can retry it now."
            : undefined,
      });
      setFieldError(null);
      router.refresh();
    } catch {
      setFieldError(
        "Network error while requesting the M-Pesa prompt. Its status may be uncertain; retry the same details without changing them.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckStatus(): Promise<void> {
    if (!statusCheckPaymentId || checkingStatus) return;

    setCheckingStatus(true);
    try {
      const response = await fetch(
        `/api/invoices/${invoiceId}/stk-push/${statusCheckPaymentId}/check`,
        {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          referrerPolicy: "no-referrer",
          headers: { "X-CSRF-Protection": "1" },
        },
      );
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const apiError = getApiError(payload);
        notifications.error(
          apiError?.message ??
            "The payment status could not be checked. Do not retry while its status is uncertain.",
          true,
        );
        return;
      }

      const result = getStkPushStatusResult(payload);
      if (!result) {
        notifications.error(
          "The status response could not be verified. Do not retry while its status is uncertain.",
          true,
        );
        return;
      }

      if (result.providerStatus === "FAILED") {
        idempotencyKeyRef.current = null;
        setAttemptProgress({
          paymentId: statusCheckPaymentId,
          status: "FAILED",
          amount,
          phoneNumber,
          failureMessage:
            result.failureMessage ??
            "The M-Pesa prompt failed. You can retry it now.",
        });
        notifications.error(
          result.failureMessage ??
            "The M-Pesa prompt failed. You can retry it now.",
          true,
        );
      } else if (result.providerStatus === "COMPLETED") {
        notifications.success(
          "Daraja reports the prompt completed. Waiting for the callback receipt before marking the invoice paid.",
        );
      } else if (result.status === "PENDING") {
        notifications.error(
          "Daraja has not confirmed a final result. The payment remains pending; do not retry.",
          true,
        );
      } else {
        notifications.success(
          `This M-Pesa attempt is already ${result.status}.`,
        );
      }
      router.refresh();
    } catch {
      notifications.error(
        "Network error while checking M-Pesa status. The attempt remains unchanged; do not retry while its status is uncertain.",
        true,
      );
    } finally {
      setCheckingStatus(false);
    }
  }

  function retryFailedAttempt(): void {
    idempotencyKeyRef.current = null;
    setFieldError(null);
    setAttemptProgress(null);
  }

  const displayAttemptProgress =
    attemptProgress?.status === "PENDING" &&
    attemptProgress.paymentId === stkPaymentId
      ? stkPaymentStatus === "COMPLETED"
        ? { ...attemptProgress, status: "COMPLETED" as const }
        : stkPaymentStatus === "REVERSED"
          ? { ...attemptProgress, status: "REVERSED" as const }
          : stkPaymentStatus === "FAILED"
            ? {
                ...attemptProgress,
                status: "FAILED" as const,
                failureMessage:
                  stkPaymentFailureMessage ??
                  "The M-Pesa prompt failed. You can retry it now.",
              }
            : attemptProgress
      : attemptProgress;

  const triggerClassName = dense
    ? "native-press inline-flex min-h-9 items-center justify-center gap-1 rounded-full bg-[#00658c] px-2.5 text-xs font-bold text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
    : compact
      ? "native-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-teal-800 px-4 py-2.5 text-sm font-bold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
      : "native-press inline-flex min-h-10 items-center justify-center rounded-lg border border-teal-800 px-3 py-2 text-xs font-bold text-teal-900 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800";

  return (
    <>
      {displayAttemptProgress?.status === "PENDING" ||
      (!attemptProgress && stkPaymentStatus === "PENDING") ? (
        <div
          className={`flex items-center gap-2 ${
            dense
              ? "min-h-9 justify-center"
              : compact
                ? "min-h-11 justify-between"
                : "min-h-10 justify-center"
          }`}
          title="Waiting for an M-Pesa result"
        >
          {!dense && (
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-amber-900">
              <StkWaveIndicator />
              Waiting for M-Pesa response
            </span>
          )}
          <button
            aria-label={`Check M-Pesa status for invoice ${invoiceNumber}`}
            className={`inline-flex shrink-0 items-center justify-center gap-1.5 border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-900 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:opacity-60 ${
              dense
                ? "size-9 rounded-full"
                : "min-h-10 rounded-lg px-2.5"
            }`}
            disabled={!statusCheckPaymentId || checkingStatus}
            onClick={() => void handleCheckStatus()}
            title={
              !statusCheckPaymentId
                ? "This attempt has no Daraja reference and cannot be queried yet."
                : "Query Daraja and refresh this payment status"
            }
            type="button"
          >
            <svg
              aria-hidden="true"
              className={`size-4 ${checkingStatus ? "animate-spin" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M20 7v5h-5M4 17v-5h5" />
              <path d="M5.5 9A7 7 0 0 1 18 6l2 1M4 17l2 1a7 7 0 0 0 12.5-3" />
            </svg>
            {!dense && (
              <span>{checkingStatus ? "Checking…" : "Check status"}</span>
            )}
          </button>
          {!dense && !statusCheckPaymentId && (
            <span className="text-xs text-amber-900">
              No Daraja reference; do not retry yet.
            </span>
          )}
        </div>
      ) : stkPaymentStatus === "FAILED" ? (
        <div
          className={`flex items-center gap-2 ${
            compact ? "min-h-11 justify-between" : "min-h-10 justify-center"
          }`}
          title={stkPaymentFailureMessage ?? "The M-Pesa prompt failed."}
        >
          {!dense && (
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--err)]">
                Failed
              </p>
              {compact && stkPaymentFailureMessage && (
                <p className="mt-0.5 max-w-[220px] text-[11px] leading-4 text-[var(--err)]">
                  {stkPaymentFailureMessage}
                </p>
              )}
            </div>
          )}
          <button
            aria-label={`Retry failed M-Pesa request for invoice ${invoiceNumber}`}
            className={`inline-grid shrink-0 place-items-center border border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${
              dense ? "size-9 rounded-full" : "size-10 rounded-lg"
            }`}
            onClick={openDialog}
            title={stkPaymentFailureMessage ?? "Retry failed M-Pesa request"}
            type="button"
          >
            <svg
              aria-hidden="true"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M20 7v5h-5" />
              <path d="M20 12a8 8 0 1 0 2 5" />
            </svg>
          </button>
        </div>
      ) : (
        <button
          aria-label={`Request M-Pesa payment for invoice ${invoiceNumber}`}
          className={triggerClassName}
          onClick={openDialog}
          type="button"
        >
          {dense ? (
            <>
              <MaterialIcon name="payments" size={16} />
              STK
            </>
          ) : (
            "Request M-Pesa"
          )}
        </button>
      )}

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
          aria-busy={submitting || displayAttemptProgress?.status === "PENDING"}
          className="p-5 sm:p-6"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          <header className="flex items-start justify-between gap-3 border-b border-[var(--line)]/70 pb-4">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-teal-800">
                Invoice payment request
              </p>
              <h2
                className="mt-1 text-xl font-extrabold text-[var(--ink)]"
                id={titleId}
              >
                Request M-Pesa payment
              </h2>
              <p className="mt-1 break-words text-sm text-[var(--muted)]">
                {invoiceNumber} · {customerName}
              </p>
            </div>
            <button
              aria-label="Close M-Pesa request form"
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
            This sends a payment prompt to the phone below. A prompt is not a
            completed payment; the invoice stays unpaid until M-Pesa confirms
            it. Use a whole KES amount from 1 to 150,000.
          </p>

          {(submitting || displayAttemptProgress) && (
            <div
              aria-atomic="true"
              aria-live="polite"
              className={`mt-4 flex items-start gap-3 rounded-2xl p-4 ${
                displayAttemptProgress?.status === "FAILED"
                  ? "bg-[var(--err-bg)] text-[var(--err)]"
                  : displayAttemptProgress?.status === "COMPLETED"
                    ? "bg-[var(--ok-bg)] text-[var(--ok)]"
                    : displayAttemptProgress?.status === "REVERSED"
                      ? "bg-[var(--surface-container-high)] text-[var(--ink)]"
                      : "bg-[var(--info-bg)] text-[var(--deep)]"
              }`}
              role={
                displayAttemptProgress?.status === "FAILED" ? "alert" : "status"
              }
            >
              {submitting || displayAttemptProgress?.status === "PENDING" ? (
                <StkWaveIndicator />
              ) : (
                <MaterialIcon
                  name={
                    displayAttemptProgress?.status === "COMPLETED"
                      ? "check_circle"
                      : displayAttemptProgress?.status === "FAILED"
                        ? "warning"
                        : "info"
                  }
                  size={20}
                />
              )}
              <div>
                <p className="font-bold">
                  {submitting
                    ? "Sending STK push"
                    : displayAttemptProgress?.status === "PENDING"
                      ? "STK push sent"
                      : displayAttemptProgress?.status === "COMPLETED"
                        ? "Payment confirmed"
                        : displayAttemptProgress?.status === "FAILED"
                          ? "STK push failed"
                          : "Payment reversed"}
                </p>
                <p className="mt-1 text-sm leading-5">
                  {submitting
                    ? "Sending the secure prompt to M-Pesa."
                    : displayAttemptProgress?.status === "PENDING"
                      ? `Waiting for the customer to enter their PIN on ${displayAttemptProgress.phoneNumber}. Do not send another prompt.`
                      : displayAttemptProgress?.status === "COMPLETED"
                        ? "M-Pesa's callback confirmed the payment. The invoice register is refreshing."
                        : displayAttemptProgress?.status === "FAILED"
                          ? displayAttemptProgress.failureMessage
                          : "This payment was reversed. Review the invoice balance before requesting another payment."}
                </p>
              </div>
            </div>
          )}

          {!displayAttemptProgress && (
          <div className="mt-4 space-y-3.5">
            <div>
              <label
                className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                htmlFor={amountId}
              >
                Amount to request (KES)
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
                  idempotencyKeyRef.current = null;
                  setFieldError(null);
                }}
                required
                value={amount}
              />
            </div>

            <div>
              <label
                className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                htmlFor={phoneId}
              >
                Customer M-Pesa phone number
              </label>
              <input
                autoComplete="tel"
                className="mt-1 block min-h-12 w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--ink)] focus:border-teal-700 focus:outline-none focus:ring-4 focus:ring-teal-700/15 disabled:cursor-not-allowed disabled:bg-[var(--tint)]/50 sm:text-sm"
                disabled={submitting}
                id={phoneId}
                inputMode="tel"
                maxLength={20}
                onChange={(event) => {
                  setPhoneNumber(event.target.value);
                  idempotencyKeyRef.current = null;
                  setFieldError(null);
                }}
                required
                value={phoneNumber}
              />
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                Confirm this number with the customer before sending the
                prompt.
              </p>
            </div>

          {fieldError && (
            <p
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm leading-5 text-red-800"
              role="alert"
            >
              {fieldError}
            </p>
          )}
          </div>
          )}

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {displayAttemptProgress?.status === "FAILED" ? (
              <>
                <button
                  className="native-press min-h-11 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-bold text-[var(--ink)] hover:bg-[var(--tint)]"
                  onClick={closeDialog}
                  type="button"
                >
                  Close
                </button>
                <button
                  className="native-press min-h-11 rounded-full bg-teal-800 px-5 text-sm font-bold text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
                  onClick={retryFailedAttempt}
                  type="button"
                >
                  Retry prompt
                </button>
              </>
            ) : displayAttemptProgress ? (
              <button
                className="native-press min-h-11 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-bold text-[var(--ink)] hover:bg-[var(--tint)]"
                onClick={closeDialog}
                type="button"
              >
                Close
              </button>
            ) : (
              <>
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
                  {submitting ? "Sending prompt…" : "Send M-Pesa prompt"}
                </button>
              </>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}
