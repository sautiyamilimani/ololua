"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useNotifications } from "@/components/notifications/notification-provider";
import { MaterialIcon } from "@/components/ui/material-icon";
import { OptionalNoteDisclosure } from "@/components/ui/optional-note-disclosure";
import type { SubmittableMeterAssignment } from "@/lib/meter-readings/query";

type MeterReadingSubmitFormProps = {
  assignments: SubmittableMeterAssignment[];
  initialAssignmentId?: string;
  compact?: boolean;
};

type CustomerGroup = {
  customerId: string;
  customerName: string;
  assignments: SubmittableMeterAssignment[];
};

function parseReadingToMilliUnits(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,3})?$/u.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  if (whole.length > 9) return null;
  return BigInt(whole) * BigInt(1000) + BigInt(fraction.padEnd(3, "0"));
}

function formatMilliUnits(value: bigint): string {
  const whole = value / BigInt(1000);
  const fraction = (value % BigInt(1000)).toString().padStart(3, "0");
  return `${whole}.${fraction}`;
}

function formatNairobiDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(iso));
}

function formatKes(amount: string): string {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return `KES ${amount}`;
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

function createIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `reading-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function MeterReadingSubmitForm({
  assignments,
  initialAssignmentId,
  compact = false,
}: MeterReadingSubmitFormProps) {
  const router = useRouter();
  const notifications = useNotifications();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const customerGroups = useMemo<CustomerGroup[]>(() => {
    const byCustomer = new Map<string, CustomerGroup>();
    for (const item of assignments) {
      const existing = byCustomer.get(item.customerId);
      if (existing) {
        existing.assignments.push(item);
      } else {
        byCustomer.set(item.customerId, {
          customerId: item.customerId,
          customerName: item.customerName,
          assignments: [item],
        });
      }
    }
    return [...byCustomer.values()].sort((a, b) =>
      a.customerName.localeCompare(b.customerName),
    );
  }, [assignments]);

  const initialSelection = useMemo(() => {
    if (initialAssignmentId) {
      const match = assignments.find(
        (item) => item.assignmentId === initialAssignmentId,
      );
      if (match) {
        return {
          hasInitialMatch: true,
          customerId: match.customerId,
          assignmentId: match.assignmentId,
        };
      }
    }
    if (customerGroups.length === 1) {
      const onlyCustomer = customerGroups[0];
      return {
        hasInitialMatch: false,
        customerId: onlyCustomer.customerId,
        assignmentId:
          onlyCustomer.assignments.length === 1
            ? onlyCustomer.assignments[0].assignmentId
            : "",
      };
    }
    return {
      hasInitialMatch: false,
      customerId: "",
      assignmentId: "",
    };
  }, [assignments, customerGroups, initialAssignmentId]);

  const [isOpen, setIsOpen] = useState(initialSelection.hasInitialMatch);
  const [customerId, setCustomerId] = useState(initialSelection.customerId);
  const [assignmentId, setAssignmentId] = useState(initialSelection.assignmentId);
  const [currentReading, setCurrentReading] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const effectiveCustomerId = useMemo(() => {
    if (customerGroups.some((group) => group.customerId === customerId)) {
      return customerId;
    }
    if (customerGroups.length === 1) {
      return customerGroups[0].customerId;
    }
    return "";
  }, [customerGroups, customerId]);

  const customerMeters = useMemo(() => {
    const group = customerGroups.find(
      (item) => item.customerId === effectiveCustomerId,
    );
    return group?.assignments ?? [];
  }, [customerGroups, effectiveCustomerId]);

  const effectiveAssignmentId = useMemo(() => {
    if (customerMeters.some((item) => item.assignmentId === assignmentId)) {
      return assignmentId;
    }
    if (customerMeters.length === 1) {
      return customerMeters[0].assignmentId;
    }
    return "";
  }, [customerMeters, assignmentId]);

  const selectedAssignment = useMemo(
    () =>
      customerMeters.find(
        (item) => item.assignmentId === effectiveAssignmentId,
      ) ?? null,
    [customerMeters, effectiveAssignmentId],
  );

  const baselineMilli = useMemo(
    () =>
      selectedAssignment
        ? parseReadingToMilliUnits(selectedAssignment.baselineReading)
        : null,
    [selectedAssignment],
  );

  const currentMilli = useMemo(
    () => parseReadingToMilliUnits(currentReading),
    [currentReading],
  );

  const consumptionPreview = useMemo(() => {
    if (baselineMilli === null || currentMilli === null) return null;
    if (currentMilli < baselineMilli) return { kind: "too-low" as const };
    const diff = currentMilli - baselineMilli;
    return {
      kind: "valid" as const,
      value: formatMilliUnits(diff),
      isZero: diff === BigInt(0),
    };
  }, [baselineMilli, currentMilli]);

  function rotateIdempotencyKey(): void {
    idempotencyKeyRef.current = null;
  }

  function openModal(): void {
    setCustomerId(initialSelection.customerId);
    setAssignmentId(initialSelection.assignmentId);
    setCurrentReading("");
    setNotes("");
    setFieldError(null);
    rotateIdempotencyKey();
    setIsOpen(true);
  }

  function closeModal(): void {
    if (submitting) return;
    setIsOpen(false);
  }

  function handleCustomerChange(nextCustomerId: string): void {
    setCustomerId(nextCustomerId);
    const nextMeters =
      customerGroups.find((group) => group.customerId === nextCustomerId)
        ?.assignments ?? [];
    setAssignmentId(nextMeters.length === 1 ? nextMeters[0].assignmentId : "");
    setFieldError(null);
    rotateIdempotencyKey();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    if (!effectiveCustomerId) {
      setFieldError("Choose a customer first.");
      return;
    }
    if (!selectedAssignment) {
      setFieldError("Choose an active meter for this customer.");
      return;
    }
    if (currentMilli === null) {
      setFieldError(
        "Enter a valid non-negative meter reading with up to 3 decimal places.",
      );
      return;
    }
    if (consumptionPreview?.kind === "too-low") {
      setFieldError(
        `Current reading cannot be lower than the ${selectedAssignment.baselineReading} m³ baseline.`,
      );
      return;
    }

    setFieldError(null);
    setSubmitting(true);

    const idempotencyKey = idempotencyKeyRef.current ?? createIdempotencyKey();
    idempotencyKeyRef.current = idempotencyKey;

    try {
      const response = await fetch("/api/meter-readings", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify({
          meterAssignmentId: selectedAssignment.assignmentId,
          currentReading: currentReading.trim(),
          idempotencyKey,
          notes: notes.trim() || null,
        }),
      });

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const errorObj =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          payload.error &&
          typeof payload.error === "object"
            ? (payload.error as { code?: unknown; message?: unknown })
            : null;
        const message =
          typeof errorObj?.message === "string"
            ? errorObj.message
            : "The meter reading could not be submitted.";

        rotateIdempotencyKey();
        setFieldError(message);
        return;
      }

      const dataObj =
        payload &&
        typeof payload === "object" &&
        "data" in payload &&
        payload.data &&
        typeof payload.data === "object"
          ? (payload.data as {
              reading?: {
                consumption?: string;
                invoice?: { invoiceNumber?: string; totalAmount?: string };
              };
            })
          : null;

      const consumption = dataObj?.reading?.consumption ?? "0.000";
      const invoiceNumber = dataObj?.reading?.invoice?.invoiceNumber;
      const totalAmount = dataObj?.reading?.invoice?.totalAmount;

      rotateIdempotencyKey();
      setCurrentReading("");
      setNotes("");
      setFieldError(null);
      setIsOpen(false);

      notifications.success(
        invoiceNumber && totalAmount
          ? `Reading accepted (${consumption} m³). Generated ${invoiceNumber} for ${formatKes(totalAmount)}.`
          : `Reading accepted (${consumption} m³).`,
      );
      router.refresh();
    } catch {
      setFieldError(
        "Network error while submitting reading. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        aria-label={compact ? "Add a meter reading" : "Add meter reading"}
        className={
          compact
            ? "native-press inline-flex min-h-14 shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--blue)] px-5 text-sm font-bold text-white shadow-[var(--shadow-fab)]"
            : "native-press inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--blue)] px-5 py-2.5 text-sm font-bold text-white shadow-sm"
        }
        onClick={openModal}
        type="button"
      >
        <MaterialIcon name="add" size={20} />
        <span>Add</span>
      </button>

      <dialog
        aria-labelledby={titleId}
        className="ololua-confirm-dialog ololua-dialog-wide meter-reading-dialog"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeModal();
          }
        }}
        onClose={() => setIsOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeModal();
          }
        }}
        ref={dialogRef}
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 pb-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--blue)]">
                New meter reading
              </p>
              <h2
                className="mt-1 text-xl font-extrabold text-[var(--ink)]"
                id={titleId}
              >
                Record &amp; verify reading
              </h2>
            </div>
            <button
              aria-label="Close modal"
              className="native-press flex size-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--tint)]"
              disabled={submitting}
              onClick={closeModal}
              type="button"
            >
              <MaterialIcon name="close" size={18} />
            </button>
          </div>

          {assignments.length === 0 ? (
            <div className="py-5">
              <p className="text-sm text-[var(--muted)]">
                No eligible meters are available. Each active meter can have
                only one reading per Nairobi calendar month; ask an
                administrator or superadministrator to correct an existing
                reading if needed.
              </p>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  className="native-press min-h-11 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-bold text-[var(--ink)] hover:bg-[var(--tint)]"
                  onClick={closeModal}
                  type="button"
                >
                  Close
                </button>
                <Link
                  className="native-press inline-flex min-h-11 items-center rounded-full px-5 text-sm font-bold text-white"
                  href="/dashboard/meters"
                  style={{
                    background:
                      "linear-gradient(135deg, var(--blue), var(--teal))",
                  }}
                >
                  Open meters directory
                </Link>
              </div>
            </div>
          ) : (
            <form
              className="mt-4 space-y-3.5"
              noValidate
              onSubmit={(event) => void handleSubmit(event)}
            >
              <p className="text-sm leading-6 text-[var(--muted)]">
                One reading per meter per Nairobi calendar month. The system
                records the time automatically; an administrator or
                superadministrator must correct an accepted reading.
              </p>
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label
                    className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                    htmlFor="reading-customer"
                  >
                    1. Customer
                  </label>
                  <select
                    className="mt-1 block min-h-[48px] w-full rounded-xl bg-[var(--surface-container)] px-3 py-2 text-base text-[var(--ink)] outline-none focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20 sm:text-sm"
                    id="reading-customer"
                    onChange={(event) =>
                      handleCustomerChange(event.target.value)
                    }
                    value={effectiveCustomerId}
                  >
                    {customerGroups.length > 1 && (
                      <option value="">Choose customer…</option>
                    )}
                    {customerGroups.map((group) => (
                      <option
                        key={`cust-opt-${group.customerId}`}
                        value={group.customerId}
                      >
                        {group.customerName} ({group.assignments.length}{" "}
                        {group.assignments.length === 1 ? "meter" : "meters"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                    htmlFor="reading-assignment"
                  >
                    2. Meter
                  </label>
                  <select
                    className="mt-1 block min-h-[48px] w-full rounded-xl bg-[var(--surface-container)] px-3 py-2 text-base text-[var(--ink)] outline-none focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20 disabled:cursor-not-allowed disabled:bg-[var(--surface-container-high)] disabled:text-[var(--muted)] sm:text-sm"
                    disabled={!effectiveCustomerId}
                    id="reading-assignment"
                    onChange={(event) => {
                      setAssignmentId(event.target.value);
                      setFieldError(null);
                      rotateIdempotencyKey();
                    }}
                    value={effectiveAssignmentId}
                  >
                    {!effectiveCustomerId ? (
                      <option value="">Choose a customer first…</option>
                    ) : (
                      <>
                        {customerMeters.length > 1 && (
                          <option value="">Choose meter…</option>
                        )}
                        {customerMeters.map((item) => (
                          <option
                            key={`assign-opt-${item.assignmentId}`}
                            value={item.assignmentId}
                          >
                            {item.meterSerialNumber} • {item.accountNumber}
                            {item.locationDescription
                              ? ` (${item.locationDescription})`
                              : ""}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>
              </div>

              {selectedAssignment && (
                <div                 className="rounded-xl bg-[var(--surface-container)] px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <div>
                      <span className="font-semibold text-[var(--muted)]">
                        Baseline:{" "}
                      </span>
                      <span className="font-mono text-sm font-bold tabular-nums text-[var(--ink)]">
                        {selectedAssignment.baselineReading} m³
                      </span>
                      <span className="ml-1.5 text-[var(--muted)]">
                        (
                        {selectedAssignment.latestReadingAt
                          ? `read ${formatNairobiDateTime(selectedAssignment.latestReadingAt)}`
                          : "initial"}
                        )
                      </span>
                    </div>
                    <div className="text-[var(--muted)]">
                      <span className="font-mono font-semibold text-[var(--ink)]">
                        {selectedAssignment.accountNumber}
                      </span>{" "}
                      • {selectedAssignment.serviceVariantName}
                      {selectedAssignment.locationDescription
                        ? ` • ${selectedAssignment.locationDescription}`
                        : ""}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label
                  className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                  htmlFor="current-reading"
                >
                  3. Current reading (m³)
                </label>
                <input
                  aria-describedby={
                    fieldError
                      ? "reading-submit-error"
                      : "reading-consumption-hint"
                  }
                  aria-invalid={
                    fieldError !== null ||
                    consumptionPreview?.kind === "too-low"
                  }
                  autoComplete="off"
                  className="mt-1 block min-h-[48px] w-full rounded-xl bg-[var(--surface-container)] px-3.5 py-2 font-mono text-base tabular-nums text-[var(--ink)] outline-none focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20 sm:text-sm"
                  id="current-reading"
                  inputMode="decimal"
                  onChange={(event) => {
                    setCurrentReading(event.target.value);
                    setFieldError(null);
                    rotateIdempotencyKey();
                  }}
                  placeholder={selectedAssignment?.baselineReading ?? "0.000"}
                  required
                  type="text"
                  value={currentReading}
                />
              </div>

              <div aria-live="polite" id="reading-consumption-hint">
                {consumptionPreview?.kind === "too-low" && (
                  <p className="rounded-xl border border-[var(--err)]/25 bg-[var(--err-bg)] px-3.5 py-2 text-sm font-medium text-[var(--err)]">
                    Current reading is below the baseline (
                    <span className="font-mono tabular-nums">
                      {selectedAssignment?.baselineReading} m³
                    </span>
                    ).
                  </p>
                )}
                {consumptionPreview?.kind === "valid" &&
                  consumptionPreview.isZero && (
                    <p className="rounded-xl border border-[var(--warn)]/25 bg-[var(--warn-bg)] px-3.5 py-2 text-sm font-medium text-[var(--warn)]">
                      Consumption:{" "}
                      <span className="font-mono font-bold tabular-nums">
                        0.000 m³
                      </span>{" "}
                      — will be flagged for unusual zero consumption.
                    </p>
                  )}
                {consumptionPreview?.kind === "valid" &&
                  !consumptionPreview.isZero && (
                    <p className="rounded-xl border border-[var(--ok)]/25 bg-[var(--ok-bg)] px-3.5 py-2 text-sm font-medium text-[var(--ok)]">
                      Verified consumption:{" "}
                      <span className="font-mono font-bold tabular-nums">
                        {consumptionPreview.value} m³
                      </span>{" "}
                      <span className="text-xs opacity-90">
                        ({selectedAssignment?.baselineReading} →{" "}
                        {currentReading.trim()} m³)
                      </span>
                    </p>
                  )}
              </div>

              <OptionalNoteDisclosure>
                <label
                  className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)]"
                  htmlFor="reading-notes"
                >
                  Field note
                </label>
                <input
                  className="mt-1 block min-h-[46px] w-full rounded-xl bg-[var(--surface-container)] px-3.5 py-2 text-base text-[var(--ink)] outline-none focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20 sm:text-sm"
                  id="reading-notes"
                  maxLength={300}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Gate access, meter condition, or observer note"
                  type="text"
                  value={notes}
                />
              </OptionalNoteDisclosure>

              {fieldError && (
                <p
                  className="rounded-xl border border-[var(--err)]/25 bg-[var(--err-bg)] px-3.5 py-2 text-sm font-medium text-[var(--err)]"
                  id="reading-submit-error"
                  role="alert"
                >
                  {fieldError}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 pt-3.5 sm:flex-row sm:justify-end">
                <button
                  className="native-press min-h-11 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-bold text-[var(--ink)] hover:bg-[var(--tint)]"
                  disabled={submitting}
                  onClick={closeModal}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="native-press inline-flex min-h-11 items-center justify-center rounded-full px-6 text-sm font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={submitting}
                  style={{
                    background:
                      "linear-gradient(135deg, var(--blue), var(--teal))",
                  }}
                  type="submit"
                >
                  {submitting
                    ? "Submitting reading..."
                    : "Accept reading & issue invoice"}
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
