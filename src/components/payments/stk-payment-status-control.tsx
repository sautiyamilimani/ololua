"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useNotifications } from "@/components/notifications/notification-provider";

type StkPaymentStatusResult = {
  status: "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";
  providerStatus: "COMPLETED" | "FAILED" | null;
  failureMessage: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getApiError(value: unknown): { message: string } | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  return typeof value.error.message === "string"
    ? { message: value.error.message }
    : null;
}

function getStkPaymentStatusResult(
  value: unknown,
): StkPaymentStatusResult | null {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return null;
  }

  const { payment, providerStatus, failureMessage } = value.data;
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

export function StkPaymentStatusControl({
  paymentId,
  requestedBillingId,
  receiptNumber,
  canBeQueried,
}: {
  paymentId: string;
  requestedBillingId: string;
  receiptNumber: string;
  canBeQueried: boolean;
}) {
  const router = useRouter();
  const notifications = useNotifications();
  const [checkingStatus, setCheckingStatus] = useState(false);

  async function handleCheckStatus(): Promise<void> {
    if (!canBeQueried || checkingStatus) return;

    setCheckingStatus(true);
    try {
      const response = await fetch(
        `/api/invoices/${requestedBillingId}/stk-push/${paymentId}/check`,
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

      const result = getStkPaymentStatusResult(payload);
      if (!result) {
        notifications.error(
          "The status response could not be verified. Do not retry while its status is uncertain.",
          true,
        );
        return;
      }

      if (result.providerStatus === "FAILED") {
        notifications.error(
          result.failureMessage ??
            "The M-Pesa prompt failed. You can retry it now.",
          true,
        );
      } else if (result.providerStatus === "COMPLETED") {
        notifications.success(
          "Daraja reports the payment completed. It remains pending until the callback receipt confirms settlement.",
        );
      } else if (result.status === "PENDING") {
        notifications.error(
          "Daraja has not confirmed a final result. This payment remains pending; do not retry.",
          true,
        );
      } else {
        notifications.success(`This payment is already ${result.status}.`);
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

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        aria-label={`Check M-Pesa status for payment receipt ${receiptNumber}`}
        aria-busy={checkingStatus}
        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={!canBeQueried || checkingStatus}
        onClick={() => void handleCheckStatus()}
        title={
          canBeQueried
            ? "Query Daraja and refresh this payment status"
            : "This payment has no Daraja reference to query yet."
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
        <span>{checkingStatus ? "Checking…" : "Check status"}</span>
      </button>
      {!canBeQueried && (
        <span className="text-[11px] leading-4 text-amber-900">
          No Daraja reference; do not retry yet.
        </span>
      )}
    </div>
  );
}
