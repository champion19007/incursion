import assert from "node:assert/strict";
import { test } from "node:test";
import { getLocalClockParts } from "../../apps/web/helpers/local-clock.ts";

test("date, clock and greeting use the same local timezone across midnight", () => {
  const parts = getLocalClockParts(new Date("2026-11-01T20:00:03Z"), "Asia/Kolkata");
  assert.equal(parts.date, "Monday, Nov 2");
  assert.equal(parts.time, "01:30:03");
  assert.equal(parts.greeting, "morning");
});

test("a UTC display remains on the previous date at the same instant", () => {
  const parts = getLocalClockParts(new Date("2026-11-01T20:00:03Z"), "UTC");
  assert.equal(parts.date, "Sunday, Nov 1");
  assert.equal(parts.time, "20:00:03");
  assert.equal(parts.greeting, "evening");
});

test("clock displays advancing seconds and midnight as 00", () => {
  assert.equal(getLocalClockParts(new Date("2026-11-01T00:00:00Z"), "UTC").time, "00:00:00");
  assert.equal(getLocalClockParts(new Date("2026-11-01T00:00:01Z"), "UTC").time, "00:00:01");
});

test("an invalid timezone falls back to the device timezone", () => {
  const parts = getLocalClockParts(new Date("2026-11-01T20:00:03Z"), "not-a-timezone");
  assert.equal(parts.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
});
