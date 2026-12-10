"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useNotifications } from "@/components/notifications/notification-provider";
import { MaterialIcon } from "@/components/ui/material-icon";
import { OptionalNoteDisclosure } from "@/components/ui/optional-note-disclosure";

type Payload = Record<string, unknown>;

function isRecord(value: unknown): value is Payload {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function MeterCreateForm() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const notifications = useNotifications();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    try {
      const response = await fetch("/api/meters", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify({
          serialNumber: String(form.get("serialNumber") ?? ""),
          notes: String(form.get("notes") ?? "").trim() || null,
        }),
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {}
      if (!response.ok) {
        const code =
          isRecord(payload) && isRecord(payload.error) && typeof payload.error.code === "string"
            ? payload.error.code
            : null;
        notifications.error(
          code === "METER_CONFLICT"
            ? "A meter with this serial number already exists."
            : code === "FORBIDDEN"
              ? "You do not have permission to manage meters."
              : "The meter could not be created.",
        );
        return;
      }
      notifications.success("Meter created successfully.");
      router.push("/dashboard/meters");
      router.refresh();
    } catch {
      notifications.error("Could not reach the service. Try again.", true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={(event) => void handleSubmit(event)}>
      <div>
        <label className="mb-1.5 block text-sm font-semibold text-[var(--ink)]" htmlFor="serialNumber">
          Serial number
        </label>
        <input
          className="block min-h-12 w-full rounded-xl bg-[var(--surface-container)] px-4 py-3 text-[var(--ink)] outline-none transition placeholder:text-[var(--muted)] focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20"
          id="serialNumber"
          maxLength={50}
          name="serialNumber"
          placeholder="Enter meter serial number"
          required
        />
      </div>
      <OptionalNoteDisclosure>
        <label className="mb-1.5 block text-sm font-semibold text-[var(--ink)]" htmlFor="notes">
          Note
        </label>
        <textarea
          className="block min-h-28 w-full rounded-xl bg-[var(--surface-container)] px-4 py-3 text-[var(--ink)] outline-none transition placeholder:text-[var(--muted)] focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20"
          id="notes"
          maxLength={2000}
          name="notes"
          placeholder="Optional details about this meter"
        />
      </OptionalNoteDisclosure>
      <button
        className="native-press inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[var(--blue)] px-5 py-3 text-sm font-bold text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={submitting}
        type="submit"
      >
        {submitting ? (
          <MaterialIcon className="animate-spin" name="refresh" size={18} />
        ) : (
          <MaterialIcon name="add" size={18} />
        )}
        {submitting ? "Creating..." : "Create meter"}
      </button>
    </form>
  );
}
