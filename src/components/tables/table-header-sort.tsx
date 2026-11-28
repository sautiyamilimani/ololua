import Link from "next/link";
import {
  buildTableSortHref,
  type TableFilterQuery,
} from "@/lib/table-filter-url";

type TableHeaderSortProps = {
  pathname: string;
  query: TableFilterQuery;
  label: string;
  sortKey: string;
  currentSort?: string;
  currentDirection?: "asc" | "desc";
};

export function getTableAriaSort(
  sortKey: string,
  currentSort: string | undefined,
  currentDirection: "asc" | "desc",
): "ascending" | "descending" | "none" {
  if (currentSort !== sortKey) return "none";
  return currentDirection === "asc" ? "ascending" : "descending";
}

export function TableHeaderSort({
  pathname,
  query,
  label,
  sortKey,
  currentSort,
  currentDirection,
}: TableHeaderSortProps) {
  const isActive = currentSort === sortKey;
  const nextDirection =
    isActive && currentDirection === "asc" ? "desc" : "asc";
  const href = buildTableSortHref(
    pathname,
    query,
    sortKey,
    currentSort,
    currentDirection,
  );

  return (
    <Link
      aria-label={`Sort by ${label} ${nextDirection === "asc" ? "ascending" : "descending"}`}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-md ${
        isActive
          ? "text-blue-700 hover:bg-blue-50"
          : "text-slate-500 hover:bg-slate-100 hover:text-blue-700"
      }`}
      href={href}
      title={`Sort by ${label} ${nextDirection === "asc" ? "ascending" : "descending"}`}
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
        {isActive ? (
          currentDirection === "asc" ? (
            <path d="m7 14 5-5 5 5" />
          ) : (
            <path d="m7 10 5 5 5-5" />
          )
        ) : (
          <path d="m8 7 4-4 4 4M12 3v9m4 5-4 4-4-4m4 4v-9" />
        )}
      </svg>
    </Link>
  );
}
