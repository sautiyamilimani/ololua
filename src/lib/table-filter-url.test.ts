import assert from "node:assert/strict";
import test from "node:test";
import { buildTableFilterHref, buildTableSortHref } from "./table-filter-url";

test("table filter links preserve other filters and the search term", () => {
  assert.equal(
    buildTableFilterHref(
      "/dashboard/meters",
      { q: "MTR 1", status: "active", assignment: "assigned" },
      "status",
      "defective",
    ),
    "/dashboard/meters?q=MTR+1&status=defective&assignment=assigned",
  );
});

test("selecting the default removes only that filter", () => {
  assert.equal(
    buildTableFilterHref(
      "/dashboard/meters",
      { q: "MTR_1", status: "defective", assignment: "assigned" },
      "status",
      "all",
    ),
    "/dashboard/meters?q=MTR_1&assignment=assigned",
  );
});

test("sort links preserve active filters and replace the previous sort", () => {
  assert.equal(
    buildTableSortHref(
      "/dashboard/meters",
      {
        q: "MTR 1",
        status: "active",
        assignment: "assigned",
        sort: "serial",
        direction: "desc",
      },
      "status",
      "serial",
      "desc",
    ),
    "/dashboard/meters?q=MTR+1&status=active&assignment=assigned&sort=status&direction=asc",
  );
});

test("clicking the active ascending sort reverses its direction", () => {
  assert.equal(
    buildTableSortHref(
      "/dashboard/invoices",
      { status: "OVERDUE" },
      "due",
      "due",
      "asc",
    ),
    "/dashboard/invoices?status=OVERDUE&sort=due&direction=desc",
  );
});
