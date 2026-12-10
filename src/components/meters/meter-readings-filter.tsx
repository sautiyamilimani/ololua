"use client";

import Link from "next/link";
import { MaterialIcon } from "@/components/ui/material-icon";

type MeterReadingsFilterProps = {
  searchTerm: string;
  unusualOnly: boolean;
  assignmentId?: string;
};

export function MeterReadingsFilter({
  searchTerm,
  unusualOnly,
  assignmentId,
}: MeterReadingsFilterProps) {
  const filterHref = (nextUnusualOnly: boolean) => {
    const query = new URLSearchParams();
    if (searchTerm) query.set("q", searchTerm);
    if (assignmentId) query.set("assignmentId", assignmentId);
    if (nextUnusualOnly) query.set("unusual", "1");
    const serialized = query.toString();
    return `/dashboard/meter-readings${serialized ? `?${serialized}` : ""}`;
  };

  return (
    <div className="space-y-3">
      <form action="/dashboard/meter-readings" className="flex flex-col gap-2 sm:flex-row" method="get">
      {assignmentId ? (
        <input name="assignmentId" type="hidden" value={assignmentId} />
      ) : null}
        <label className="sr-only" htmlFor="readings-search">
          Search customer, location, meter, account, or invoice
        </label>
        <div className="relative min-w-0 flex-1">
          <MaterialIcon
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            name="search"
            size={20}
          />
          <input
            autoComplete="off"
            className="m3-search-input block min-h-11 w-full py-2.5 pl-12 pr-14 text-base outline-none placeholder:text-[var(--muted)] sm:text-sm"
            defaultValue={searchTerm}
            id="readings-search"
            maxLength={100}
            name="q"
            placeholder="Customer, location, meter, account, or invoice"
            type="search"
          />
          {unusualOnly ? <input name="unusual" type="hidden" value="1" /> : null}
          <button
            aria-label="Search meter readings"
            className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-[#c5e7ff] text-[#001e2c]"
            type="submit"
          >
            <MaterialIcon name="search" size={18} />
          </button>
        </div>
      </form>
      <div aria-label="Filter meter readings" className="m3-filter-chip-row flex flex-wrap gap-2">
        {[
          { unusual: false, label: "All" },
          { unusual: true, label: "0 m³" },
        ].map((option) => (
          <Link
            aria-current={unusualOnly === option.unusual ? "page" : undefined}
            className={`m3-filter-chip inline-flex min-h-9 items-center px-4 text-sm font-semibold transition hover:bg-[var(--surface-container-high)] ${
              unusualOnly === option.unusual
                ? "bg-[#c5e7ff] text-[#001e2c]"
                : "text-[var(--ink)]"
            }`}
            href={filterHref(option.unusual)}
            key={option.label}
          >
            {option.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
