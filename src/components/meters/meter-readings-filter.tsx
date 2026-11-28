"use client";

import type { ChangeEvent } from "react";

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
  const submitOnChange = (event: ChangeEvent<HTMLSelectElement>) => {
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <form action="/dashboard/meter-readings" className="space-y-3" method="get">
      {assignmentId ? (
        <input name="assignmentId" type="hidden" value={assignmentId} />
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="readings-search">
          Search meter serial, customer, account, or invoice number
        </label>
        <input
          autoComplete="off"
          className="block min-h-[50px] w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--ink)] sm:text-sm"
          defaultValue={searchTerm}
          id="readings-search"
          maxLength={100}
          name="q"
          placeholder="Search serial, customer, account, or invoice"
          type="search"
        />
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="readings-unusual-filter">
            Consumption filter
          </label>
          <select
            className="min-h-[50px] flex-1 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm font-medium text-[var(--ink)] sm:w-44"
            defaultValue={unusualOnly ? "1" : "all"}
            id="readings-unusual-filter"
            name="unusual"
            onChange={submitOnChange}
          >
            <option value="all">All readings</option>
            <option value="1">Zero consumption (0 m³)</option>
          </select>
          <button
            className="native-press min-h-[50px] shrink-0 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--tint)]"
            type="submit"
          >
            Filter
          </button>
        </div>
      </div>
    </form>
  );
}
