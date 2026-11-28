"use client";

import { useId, useRef } from "react";

export type TableRowDetail = {
  label: string;
  value: string;
};

export function TableRowDetailsDialog({
  details,
  title,
  triggerLabel,
}: {
  details: readonly TableRowDetail[];
  title: string;
  triggerLabel: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return (
    <>
      <button
        aria-label={triggerLabel}
        className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition hover:border-teal-700 hover:bg-teal-50 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
        onClick={() => dialogRef.current?.showModal()}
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
        className="ololua-confirm-dialog ololua-dialog-wide"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dialogRef.current?.close();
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
                className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4"
                key={detail.label}
              >
                <dt className="text-sm font-medium text-slate-500">
                  {detail.label}
                </dt>
                <dd className="break-words text-sm text-slate-900">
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
