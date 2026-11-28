"use client";

export function MeterDirectoryFilter({
  searchTerm,
  statusFilter,
  assignmentFilter,
  sort,
  direction,
}: {
  searchTerm: string;
  statusFilter: "all" | "active" | "defective";
  assignmentFilter: "all" | "assigned" | "unassigned";
  sort: string;
  direction: "asc" | "desc";
}) {
  return (
    <form action="/dashboard/meters" className="mb-6" method="get">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="meter-search">
          Search by serial number
        </label>
        <input
          autoComplete="off"
          className="block min-h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-teal-700 focus:ring-4 focus:ring-teal-700/15"
          defaultValue={searchTerm}
          id="meter-search"
          maxLength={100}
          name="q"
          placeholder="Search serial number"
          type="search"
        />
        {statusFilter !== "all" && (
          <input name="status" type="hidden" value={statusFilter} />
        )}
        {assignmentFilter !== "all" && (
          <input name="assignment" type="hidden" value={assignmentFilter} />
        )}
        <input name="sort" type="hidden" value={sort} />
        <input name="direction" type="hidden" value={direction} />
        <button
          className="min-h-11 w-full shrink-0 rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-900 sm:w-auto"
          type="submit"
        >
          Search
        </button>
      </div>
    </form>
  );
}
