"use client";

import { useEffect, useId, useRef } from "react";
import { MaterialIcon } from "@/components/ui/material-icon";

export type TableRowDetail = {
  label: string;
  value: string;
};

export function TableRowDetailsDialog({
  details,
  title,
  triggerLabel,
  rowLayout = "stacked",
  closeOnViewportChange = false,
}: {
  details: readonly TableRowDetail[];
  title: string;
  triggerLabel: string;
  rowLayout?: "stacked" | "space-between";
  closeOnViewportChange?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const resizeHandlerRef = useRef<(() => void) | null>(null);
  const titleId = useId();
  const usesSpaceBetweenRows = rowLayout === "space-between";

  useEffect(
    () => () => {
      if (resizeHandlerRef.current) {
        window.removeEventListener("resize", resizeHandlerRef.current);
      }
    },
    [],
  );

  return (
    <>
      <button
        aria-label={triggerLabel}
        className="native-press inline-flex size-10 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)] transition hover:bg-[var(--surface-container-high)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue)]"
        onClick={() => {
          dialogRef.current?.showModal();
          if (closeOnViewportChange) {
            const closeOnResize = () => dialogRef.current?.close();
            resizeHandlerRef.current = closeOnResize;
            window.addEventListener("resize", closeOnResize, { once: true });
          }
        }}
        title={triggerLabel}
        type="button"
      >
        <MaterialIcon name="info" size={20} />
      </button>
      <dialog
        aria-labelledby={titleId}
        className={`ololua-confirm-dialog ololua-dialog-wide${usesSpaceBetweenRows ? " invoice-details-no-scrollbar" : ""}`}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dialogRef.current?.close();
          }
        }}
        onClose={() => {
          if (resizeHandlerRef.current) {
            window.removeEventListener("resize", resizeHandlerRef.current);
            resizeHandlerRef.current = null;
          }
        }}
        ref={dialogRef}
      >
        <div className="p-5 sm:p-7">
          <header className="flex items-start justify-between gap-4 pb-4">
            <h2
              className="text-xl font-bold tracking-tight text-[var(--ink)]"
              id={titleId}
            >
              {title}
            </h2>
            <button
              autoFocus
              aria-label="Close details"
              className="native-press inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)] transition hover:bg-[var(--surface-container-high)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue)]"
              onClick={() => dialogRef.current?.close()}
              type="button"
            >
              <MaterialIcon name="close" size={20} />
            </button>
          </header>
          <dl className="mt-3 space-y-2">
            {details.map((detail) => (
              <div
                className={
                  usesSpaceBetweenRows
                    ? "flex items-baseline justify-between gap-x-4 gap-y-1 rounded-xl bg-[var(--surface-container)] px-3 py-2"
                    : "grid gap-1 rounded-xl bg-[var(--surface-container)] px-3 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4"
                }
                key={detail.label}
              >
                <dt
                  className={`text-sm font-semibold text-[var(--muted)]${usesSpaceBetweenRows ? " shrink-0" : ""}`}
                >
                  {detail.label}
                </dt>
                <dd
                  className={`break-words text-sm text-[var(--ink)]${usesSpaceBetweenRows ? " min-w-0 text-right" : ""}`}
                >
                  {detail.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </dialog>
    </>
  );
}
