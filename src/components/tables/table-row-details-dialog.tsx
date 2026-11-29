"use client";

import { useEffect, useId, useRef } from "react";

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
        className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition hover:border-teal-700 hover:bg-teal-50 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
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
        <svg
          aria-hidden="true"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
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
          <header className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <h2
              className="text-xl font-bold tracking-tight text-slate-950"
              id={titleId}
            >
              {title}
            </h2>
            <button
              autoFocus
              aria-label="Close details"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              onClick={() => dialogRef.current?.close()}
              type="button"
            >
              <svg
                aria-hidden="true"
                className="size-5"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
                viewBox="0 0 24 24"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </header>
          <dl className="mt-4 divide-y divide-slate-100">
            {details.map((detail) => (
              <div
                className={
                  usesSpaceBetweenRows
                    ? "flex items-baseline justify-between gap-x-4 gap-y-1 py-2"
                    : "grid gap-1 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4"
                }
                key={detail.label}
              >
                <dt
                  className={`text-sm font-medium text-slate-500${usesSpaceBetweenRows ? " shrink-0" : ""}`}
                >
                  {detail.label}
                </dt>
                <dd
                  className={`break-words text-sm text-slate-900${usesSpaceBetweenRows ? " min-w-0 text-right" : ""}`}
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
