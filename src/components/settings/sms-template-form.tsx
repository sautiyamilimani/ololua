"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_SMS_TEMPLATES,
  getMissingPlaceholders,
  type SmsTemplateKey,
} from "@/lib/settings/templates";
import { useConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { useNotifications } from "@/components/notifications/notification-provider";
import { MaterialIcon } from "@/components/ui/material-icon";

type SettingsPayload = {
  invoiceDueDays: number;
  paymentReminderTemplate: string;
  paymentConfirmationTemplate: string;
  newBillTemplate: string;
  announcementTemplate: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function SmsTemplateForm({
  initialSettings,
}: {
  initialSettings: SettingsPayload;
}) {
  const router = useRouter();
  const [submittingKey, setSubmittingKey] = useState<
    SmsTemplateKey | "invoiceDueDays" | null
  >(null);
  const [invoiceDueDays, setInvoiceDueDays] = useState(
    String(initialSettings.invoiceDueDays),
  );
  const [paymentReminderTemplate, setPaymentReminderTemplate] = useState(
    initialSettings.paymentReminderTemplate,
  );
  const [paymentConfirmationTemplate, setPaymentConfirmationTemplate] = useState(
    initialSettings.paymentConfirmationTemplate,
  );
  const [newBillTemplate, setNewBillTemplate] = useState(
    initialSettings.newBillTemplate,
  );
  const [announcementTemplate, setAnnouncementTemplate] = useState(
    initialSettings.announcementTemplate,
  );
  const [submitting, setSubmitting] = useState(false);
  const [editingInvoiceDueDays, setEditingInvoiceDueDays] = useState(false);
  const [editingCards, setEditingCards] = useState<
    Record<SmsTemplateKey, boolean>
  >({
    paymentReminderTemplate: false,
    paymentConfirmationTemplate: false,
    newBillTemplate: false,
    announcementTemplate: false,
  });
  const { confirm, dialog } = useConfirmationDialog();
  const notifications = useNotifications();

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    try {
      let updateBody: Record<string, unknown>;
      if (submittingKey === "invoiceDueDays") {
        const parsedDueDays = Number(invoiceDueDays);
        if (!Number.isInteger(parsedDueDays) || parsedDueDays < 1 || parsedDueDays > 365) {
          notifications.error(
            "The invoice due period must be between 1 and 365 days.",
          );
          setSubmitting(false);
          return;
        }
        updateBody = { kind: "invoice_due_days", invoiceDueDays: parsedDueDays };
      } else if (submittingKey === "paymentReminderTemplate") {
        updateBody = {
          kind: "sms_template",
          templateKey: submittingKey,
          template: paymentReminderTemplate,
        };
      } else if (submittingKey === "paymentConfirmationTemplate") {
        updateBody = {
          kind: "sms_template",
          templateKey: submittingKey,
          template: paymentConfirmationTemplate,
        };
      } else if (submittingKey === "newBillTemplate") {
        updateBody = {
          kind: "sms_template",
          templateKey: submittingKey,
          template: newBillTemplate,
        };
      } else if (submittingKey === "announcementTemplate") {
        updateBody = {
          kind: "sms_template",
          templateKey: submittingKey,
          template: announcementTemplate,
        };
      } else {
        setSubmitting(false);
        return;
      }

      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Protection": "1",
        },
        body: JSON.stringify(updateBody),
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!response.ok) {
        const text =
          isRecord(payload) &&
          isRecord(payload.error) &&
          typeof payload.error.message === "string"
            ? payload.error.message
            : "The settings could not be saved.";
        notifications.error(text);
        return;
      }
      notifications.success("Settings saved successfully.");
      if (submittingKey === "invoiceDueDays") {
        setEditingInvoiceDueDays(false);
      } else if (submittingKey !== null) {
        setEditingCards((current) => ({
          ...current,
          [submittingKey]: false,
        }));
      }
      setSubmittingKey(null);
      router.refresh();
    } catch {
      notifications.error("Could not reach the service. Try again.", true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
    <form
      className="space-y-6"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <section className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)] sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-[var(--ink)]">
            Invoice due period
          </h2>
          <button
            aria-label={
              editingInvoiceDueDays
                ? "Cancel editing invoice due period"
                : "Edit invoice due period"
            }
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)]"
            onClick={() => {
              if (editingInvoiceDueDays) {
                setInvoiceDueDays(String(initialSettings.invoiceDueDays));
              }
              setEditingInvoiceDueDays((current) => !current);
            }}
            type="button"
          >
            <MaterialIcon name="edit" size={18} />
          </button>
        </div>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Number of days a customer has to pay after a bill is issued.
        </p>
        {editingInvoiceDueDays ? (
          <div className="mt-4 flex items-center gap-2">
            <input
              className="block min-h-11 w-28 rounded-xl border-0 bg-[var(--surface-container)] px-3 py-2.5 text-base text-[var(--ink)] outline-none transition focus:ring-2 focus:ring-[var(--blue)]"
              id="invoiceDueDays"
              max={365}
              min={1}
              onChange={(event) => setInvoiceDueDays(event.target.value)}
              type="number"
              value={invoiceDueDays}
            />
            <span className="text-sm font-medium text-[var(--muted)]">days</span>
          </div>
        ) : (
          <p className="mt-4 text-2xl font-semibold text-slate-950">
            {invoiceDueDays} days
          </p>
        )}
        {editingInvoiceDueDays && (
          <button
            className="mt-3 min-h-10 rounded-full bg-[var(--blue)] px-4 text-sm font-bold text-white disabled:opacity-60"
            disabled={submitting}
            onClick={() => setSubmittingKey("invoiceDueDays")}
            type="submit"
          >
            Save due period
          </button>
        )}
      </section>

      {[
        {
          id: "paymentReminderTemplate",
          label: "Payment reminder",
          value: paymentReminderTemplate,
          setValue: setPaymentReminderTemplate,
          keyName: "paymentReminderTemplate" as SmsTemplateKey,
        },
        {
          id: "paymentConfirmationTemplate",
          label: "Payment confirmation",
          value: paymentConfirmationTemplate,
          setValue: setPaymentConfirmationTemplate,
          keyName: "paymentConfirmationTemplate" as SmsTemplateKey,
        },
        {
          id: "newBillTemplate",
          label: "New bill",
          value: newBillTemplate,
          setValue: setNewBillTemplate,
          keyName: "newBillTemplate" as SmsTemplateKey,
        },
        {
          id: "announcementTemplate",
          label: "Announcement",
          value: announcementTemplate,
          setValue: setAnnouncementTemplate,
          keyName: "announcementTemplate" as SmsTemplateKey,
        },
      ].map((field, index) => (
        <section
          className="rounded-[18px] bg-[var(--surface-container-low)] p-4 shadow-[var(--shadow-soft)] sm:p-5"
          key={field.id}
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--blue)]">
                SMS message {index + 1}
              </p>
              <label className="mt-1 block text-lg font-bold tracking-tight text-[var(--ink)]" htmlFor={field.id}>
                {field.label}
              </label>
            </div>
            <button
              aria-label={
                editingCards[field.keyName]
                  ? `Cancel editing ${field.label}`
                  : `Edit ${field.label}`
              }
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)]"
              onClick={() => {
                if (editingCards[field.keyName]) {
                  field.setValue(initialSettings[field.keyName]);
                }
                setEditingCards((current) => ({
                  ...current,
                  [field.keyName]: !current[field.keyName],
                }));
              }}
              type="button"
            >
              <MaterialIcon name="edit" size={18} />
            </button>
            {editingCards[field.keyName] && (
              <div className="flex flex-wrap gap-2">
                <button
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--surface-container)] px-3 text-xs font-semibold text-[var(--ink)]"
                  onClick={async () => {
                    const confirmed = await confirm({
                      title: "Clear this message template?",
                      description: `Clear the ${field.label.toLowerCase()} template so you can create new wording?`,
                      confirmLabel: "Clear template",
                      tone: "danger",
                    });
                    if (confirmed) field.setValue("");
                  }}
                  type="button"
                >
                  <MaterialIcon name="add" size={16} />
                  New wording
                </button>
                <button
                  className="min-h-9 rounded-full bg-[var(--surface-container)] px-3 text-xs font-semibold text-[var(--ink)]"
                  onClick={() => field.setValue(DEFAULT_SMS_TEMPLATES[field.keyName].value)}
                  type="button"
                >
                  Reset wording
                </button>
              </div>
            )}
          </div>
          {editingCards[field.keyName] ? (
            <>
              <textarea
                className="block min-h-28 w-full rounded-xl border-0 bg-[var(--surface-container)] px-3 py-2.5 text-base text-[var(--ink)] outline-none transition focus:ring-2 focus:ring-[var(--blue)]"
                id={field.id}
                maxLength={1000}
                onChange={(event) => field.setValue(event.target.value)}
                value={field.value}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {DEFAULT_SMS_TEMPLATES[field.keyName].placeholders.map((placeholder) => (
                  <button
                    className="inline-flex min-h-8 items-center rounded-full bg-[var(--surface-container)] px-2.5 text-xs font-semibold text-[var(--blue)]"
                    key={placeholder}
                    onClick={() => {
                      const textarea = document.getElementById(field.id) as HTMLTextAreaElement | null;
                      const start = textarea?.selectionStart ?? field.value.length;
                      const end = textarea?.selectionEnd ?? start;
                      field.setValue(
                        `${field.value.slice(0, start)}${placeholder}${field.value.slice(end)}`,
                      );
                    }}
                    type="button"
                  >
                    Insert {placeholder}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-800">
              {field.value}
            </p>
          )}
          {editingCards[field.keyName] && getMissingPlaceholders(field.keyName, field.value).length > 0 && (
            <p className="mt-2 text-xs font-medium text-amber-800">
              Missing placeholders: {getMissingPlaceholders(field.keyName, field.value).join(", ")}
            </p>
          )}
          {editingCards[field.keyName] && (
            <button
              className="mt-3 min-h-10 rounded-full bg-[var(--blue)] px-4 text-sm font-bold text-white disabled:opacity-60"
              disabled={submitting}
              onClick={() => setSubmittingKey(field.keyName)}
              type="submit"
            >
              Save {field.label.toLowerCase()}
            </button>
          )}
        </section>
      ))}

    </form>
    {dialog}
    </>
  );
}
