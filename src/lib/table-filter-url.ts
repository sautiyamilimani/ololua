export type TableFilterQuery = Readonly<Record<string, string | undefined>>;

export function buildTableFilterHref(
  pathname: string,
  currentQuery: TableFilterQuery,
  queryKey: string,
  value: string,
  defaultValue = "all",
): string {
  const searchParams = new URLSearchParams();

  for (const [key, queryValue] of Object.entries(currentQuery)) {
    if (queryValue && queryValue !== defaultValue) {
      searchParams.set(key, queryValue);
    }
  }

  if (value !== defaultValue) {
    searchParams.set(queryKey, value);
  } else {
    searchParams.delete(queryKey);
  }

  const query = searchParams.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function buildTableSortHref(
  pathname: string,
  currentQuery: TableFilterQuery,
  sortKey: string,
  currentSort: string | undefined,
  currentDirection: string | undefined,
): string {
  const searchParams = new URLSearchParams();

  for (const [key, queryValue] of Object.entries(currentQuery)) {
    if (
      queryValue &&
      queryValue !== "all" &&
      key !== "sort" &&
      key !== "direction"
    ) {
      searchParams.set(key, queryValue);
    }
  }

  const nextDirection =
    currentSort === sortKey && currentDirection === "asc" ? "desc" : "asc";
  searchParams.set("sort", sortKey);
  searchParams.set("direction", nextDirection);

  return `${pathname}?${searchParams.toString()}`;
}
