"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  buildTableFilterHref,
  type TableFilterQuery,
} from "@/lib/table-filter-url";

export type TableHeaderFilterOption = {
  value: string;
  label: string;
};

export function TableHeaderFilter({
  currentValue,
  label,
  options,
  pathname,
  query,
  queryKey,
}: {
  currentValue: string;
  label: string;
  options: readonly TableHeaderFilterOption[];
  pathname: string;
  query: TableFilterQuery;
  queryKey: string;
}) {
  const isActive = currentValue !== "all";
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeWhenOutside(event: PointerEvent) {
      const details = detailsRef.current;
      if (
        details?.open &&
        event.target instanceof Node &&
        !details.contains(event.target)
      ) {
        details.open = false;
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      const details = detailsRef.current;
      if (event.key === "Escape" && details?.open) {
        details.open = false;
        details.querySelector("summary")?.focus();
      }
    }

    document.addEventListener("pointerdown", closeWhenOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeWhenOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <details className="relative inline-block text-left" ref={detailsRef}>
      <summary
        aria-label={`Filter by ${label}`}
        className={`flex size-8 cursor-pointer list-none items-center justify-center rounded-md border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
          isActive
            ? "border-teal-300 bg-teal-50 text-teal-900"
            : "border-transparent text-slate-500 hover:border-slate-300 hover:bg-white hover:text-slate-900"
        }`}
        title={`Filter by ${label}`}
      >
        <svg
          aria-hidden="true"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <path d="M4 5h16l-6.5 7.5v5l-3 1v-6L4 5Z" />
        </svg>
      </summary>
      <div
        aria-label={`${label} filter options`}
        className="absolute right-0 top-full z-30 mt-1 min-w-48 rounded-xl border border-slate-200 bg-white p-2 text-sm normal-case tracking-normal text-slate-800 shadow-xl"
        role="group"
      >
        <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Filter by {label}
        </p>
        <ul className="mt-1 space-y-0.5">
          {options.map((option) => {
            const selected = currentValue === option.value;
            return (
              <li key={option.value}>
                <Link
                  aria-current={selected ? "true" : undefined}
                  className={`block rounded-lg px-2 py-2 ${
                    selected
                      ? "bg-teal-50 font-semibold text-teal-900"
                      : "hover:bg-slate-50"
                  }`}
                  href={buildTableFilterHref(
                    pathname,
                    query,
                    queryKey,
                    option.value,
                  )}
                >
                  {option.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}
