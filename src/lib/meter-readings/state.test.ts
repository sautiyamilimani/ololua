import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getNairobiMonthWindow,
  getReadingConsumption,
  isWithinNairobiMonth,
} from "./state";

test("reading consumption accepts zero and exact differences", () => {
  assert.equal(getReadingConsumption("0.000", "0.000"), "0.000");
  assert.equal(getReadingConsumption("12.500", "15.750"), "3.250");
});

test("reading consumption rejects decreasing readings", () => {
  assert.equal(getReadingConsumption("12.500", "12.499"), null);
});

test("Nairobi calendar month boundaries use local midnight", () => {
  const monthStart = new Date("2026-02-28T21:00:00.000Z");
  const window = getNairobiMonthWindow(monthStart);

  assert.equal(window.start.toISOString(), "2026-02-28T21:00:00.000Z");
  assert.equal(window.end.toISOString(), "2026-03-31T21:00:00.000Z");
  assert.equal(isWithinNairobiMonth(window.start, window), true);
  assert.equal(isWithinNairobiMonth(window.end, window), false);
});
