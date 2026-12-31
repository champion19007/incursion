// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { expect, it } from "vitest";
import { getDate } from "@incursion/utils";
import { getWeekNumberByDate } from "./helpers";

it("numbers weeks without a gap over the new year", () => {
  const sundays = [new Date(2026, 11, 20), new Date(2026, 11, 27), new Date(2027, 0, 3), new Date(2027, 0, 10)];
  expect(sundays.map(getWeekNumberByDate)).toEqual([52, 1, 2, 3]);
  // A year that starts on a Sunday.
  expect(getWeekNumberByDate(new Date(2022, 11, 31))).toBe(53);
  expect(getWeekNumberByDate(new Date(2023, 0, 1))).toBe(1);
});

it("reads a plain date as that day, and a full time as the day it was here", () => {
  expect(getDate("2026-12-31")).toEqual(new Date(2026, 11, 31));
  // 23:30 here, written as the UTC time the server sends.
  expect(getDate(new Date(2026, 11, 31, 23, 30).toISOString())).toEqual(new Date(2026, 11, 31));
  expect(getDate(new Date(2027, 0, 1, 0, 30).toISOString())).toEqual(new Date(2027, 0, 1));
  expect(getDate("not a date")).toBeUndefined();
});
