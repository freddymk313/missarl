import test from "node:test";
import assert from "node:assert/strict";
import {
  addDaysToIsoDate,
  diffIsoCalendarDays,
  parseIsoCalendarDate,
  toIsoDateSlice,
  validateIsoCalendarDate,
  validateOptionalIsoCalendarDate,
} from "../lib/date-utils";

test("parseIsoCalendarDate validates real calendar dates and rejects impossible ones", () => {
  assert.deepEqual(parseIsoCalendarDate("2024-02-29"), {
    year: 2024,
    month: 2,
    day: 29,
  });
  assert.equal(parseIsoCalendarDate("2025-02-29"), null);
  assert.equal(parseIsoCalendarDate("2026-04-31"), null);
  assert.equal(parseIsoCalendarDate("2026-13-01"), null);
  assert.equal(parseIsoCalendarDate("2026/01/15"), null);
});

test("validateIsoCalendarDate and validateOptionalIsoCalendarDate enforce YYYY-MM-DD", () => {
  assert.deepEqual(validateIsoCalendarDate("2025-11-05", "Document Date"), {
    ok: true,
    value: "2025-11-05",
  });
  const bad = validateIsoCalendarDate("2025-02-30", "Document Date");
  assert.equal(bad.ok, false);

  assert.deepEqual(validateOptionalIsoCalendarDate("", "Expected Delivery"), {
    ok: true,
    value: null,
  });
  assert.deepEqual(
    validateOptionalIsoCalendarDate(null, "Expected Delivery"),
    { ok: true, value: null },
  );
  const badOpt = validateOptionalIsoCalendarDate(
    "not-a-date",
    "Expected Delivery",
  );
  assert.equal(badOpt.ok, false);
});

test("addDaysToIsoDate and diffIsoCalendarDays do not shift across timezones", () => {
  assert.equal(addDaysToIsoDate("2026-01-30", 30), "2026-03-01");
  assert.equal(addDaysToIsoDate("2024-02-28", 1), "2024-02-29");
  assert.equal(diffIsoCalendarDays("2026-01-01", "2026-01-31"), 30);
  assert.equal(diffIsoCalendarDays("2026-02-10", "2026-02-01"), -9);
  assert.equal(toIsoDateSlice("2026-05-12T00:00:00.000Z"), "2026-05-12");
});
