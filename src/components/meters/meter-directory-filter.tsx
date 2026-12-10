"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { MaterialIcon } from "@/components/ui/material-icon";

type MeterStatusFilter = "all" | "active" | "defective";
type MeterAssignmentFilter = "all" | "assigned" | "unassigned";

export function MeterDirectoryFilter({
  searchTerm,
  statusFilter,
  assignmentFilter,
  sort,
  direction,
  resultCount,
}: {
  searchTerm: string;
  statusFilter: MeterStatusFilter;
  assignmentFilter: MeterAssignmentFilter;
  sort: string;
  direction: "asc" | "desc";
  resultCount: number;
}) {
  const [value, setValue] = useState(searchTerm);
  const formRef = useRef<HTMLFormElement>(null);

  function filterHref(
    queryKey: "status" | "assignment",
    nextValue: MeterStatusFilter | MeterAssignmentFilter,
  ): string {
    const query = new URLSearchParams();
    if (searchTerm) query.set("q", searchTerm);
    if (queryKey === "status" ? nextValue !== "all" : statusFilter !== "all") {
      query.set("status", queryKey === "status" ? nextValue : statusFilter);
    }
    if (
      queryKey === "assignment"
        ? nextValue !== "all"
        : assignmentFilter !== "all"
    ) {
      query.set(
        "assignment",
        queryKey === "assignment" ? nextValue : assignmentFilter,
      );
    }
    if (sort !== "serial") query.set("sort", sort);
    if (direction !== "asc") query.set("direction", direction);
    const serialized = query.toString();
    return `/dashboard/meters${serialized ? `?${serialized}` : ""}`;
  }

  const statusOptions: { value: MeterStatusFilter; label: string }[] = [
    { value: "all", label: "All meters" },
    { value: "active", label: "Active" },
    { value: "defective", label: "Defective" },
  ];
  const assignmentOptions: { value: MeterAssignmentFilter; label: string }[] = [
    { value: "all", label: "All assignments" },
    { value: "assigned", label: "Assigned" },
    { value: "unassigned", label: "Unassigned" },
  ];

  return (
    <div className="mb-5 space-y-3">
      <form
        action="/dashboard/meters"
        className="flex flex-col gap-2 sm:flex-row"
        method="get"
        ref={formRef}
      >
        <label className="sr-only" htmlFor="meter-search">
          Search meters by serial number, customer, account, or location
        </label>
        <div className="relative min-w-0 flex-1">
          <MaterialIcon
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            name="search"
            size={20}
          />
          <input
            autoComplete="off"
            className="m3-search-input block w-full py-2.5 pl-12 pr-24 text-base outline-none placeholder:text-[var(--muted)] sm:text-sm"
            id="meter-search"
            maxLength={100}
            name="q"
            onChange={(event) => setValue(event.currentTarget.value)}
            placeholder="Search meters, customers, accounts, locations"
            type="search"
            value={value}
          />
          <div className="absolute inset-y-0 right-2 flex items-center gap-1">
            {value && (
              <button
                aria-label="Clear meter search"
                className="grid size-8 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-container-high)]"
                onClick={() => {
                  setValue("");
                  formRef.current?.requestSubmit();
                }}
                type="button"
              >
                <MaterialIcon name="close" size={18} />
              </button>
            )}
            <button
              aria-label="Search meters"
              className="grid size-9 place-items-center rounded-full bg-[#c5e7ff] text-[#001e2c]"
              type="submit"
            >
              <MaterialIcon name="search" size={18} />
            </button>
          </div>
        </div>
        {statusFilter !== "all" && (
          <input name="status" type="hidden" value={statusFilter} />
        )}
        {assignmentFilter !== "all" && (
          <input name="assignment" type="hidden" value={assignmentFilter} />
        )}
        <input name="sort" type="hidden" value={sort} />
        <input name="direction" type="hidden" value={direction} />
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div aria-label="Filter meters by status" className="m3-filter-chip-row flex flex-wrap gap-2">
          {statusOptions.map((option) => (
            <Link
              aria-current={statusFilter === option.value ? "page" : undefined}
              className="m3-filter-chip inline-flex min-h-9 items-center px-4 text-sm font-semibold transition hover:bg-[var(--surface-container-high)]"
              href={filterHref("status", option.value)}
              key={option.value}
            >
              {option.label}
            </Link>
          ))}
        </div>
        <div
          aria-label="Filter meters by assignment"
          className="m3-filter-chip-row flex flex-wrap gap-2"
        >
          {assignmentOptions.map((option) => (
            <Link
              aria-current={
                assignmentFilter === option.value ? "page" : undefined
              }
              className="m3-filter-chip inline-flex min-h-9 items-center px-4 text-sm font-semibold transition hover:bg-[var(--surface-container-high)]"
              href={filterHref("assignment", option.value)}
              key={option.value}
            >
              {option.label}
            </Link>
          ))}
        </div>
        <p
          aria-live="polite"
          className="text-xs font-semibold text-[var(--muted)]"
        >
          {resultCount} {resultCount === 1 ? "meter" : "meters"}
        </p>
      </div>
    </div>
  );
}
