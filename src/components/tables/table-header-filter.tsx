"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  buildTableFilterHref,
  type TableFilterQuery,
} from "@/lib/table-filter-url";
import { MaterialIcon } from "@/components/ui/material-icon";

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
        className={`flex size-8 cursor-pointer list-none items-center justify-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue)] ${
          isActive
            ? "bg-[#c5e7ff] text-[#001e2c]"
            : "text-[var(--muted)] hover:bg-[var(--surface-container-high)] hover:text-[var(--ink)]"
        }`}
        title={`Filter by ${label}`}
      >
        <MaterialIcon name="filter_list" size={18} />
      </summary>
      <div
        aria-label={`${label} filter options`}
        className="absolute right-0 top-full z-30 mt-1 min-w-48 rounded-2xl bg-[var(--surface-container-low)] p-2 text-sm normal-case tracking-normal text-[var(--ink)] shadow-[var(--shadow-soft)]"
        role="group"
      >
        <p className="px-2 py-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
          Filter by {label}
        </p>
        <ul className="mt-1 space-y-0.5">
          {options.map((option) => {
            const selected = currentValue === option.value;
            return (
              <li key={option.value}>
                <Link
                  aria-current={selected ? "true" : undefined}
                  className={`block rounded-xl px-3 py-2 ${
                    selected
                      ? "bg-[#c5e7ff] font-semibold text-[#001e2c]"
                      : "hover:bg-[var(--surface-container)]"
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
