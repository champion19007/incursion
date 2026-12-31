/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { dueDateTone } from "@incursion/utils";

const pad = (n: number) => String(n).padStart(2, "0");

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  // Local calendar date, as the app compares; toISOString() is UTC and is a day behind just after
  // local midnight east of UTC, which made this test fail between 00:00 and 05:30 in India.
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

describe("due date tone", () => {
  it("is overdue from the day it is due, soon within the project's days, and nothing when finished", () => {
    expect(dueDateTone(inDays(0), "started", 3)).toBe("overdue");
    expect(dueDateTone(inDays(-2), "unstarted")).toBe("overdue");
    expect(dueDateTone(inDays(2), "started", 3)).toBe("soon");
    expect(dueDateTone(inDays(5), "started", 3)).toBeNull();
    // 0 days: only overdue work stands out.
    expect(dueDateTone(inDays(1), "started", 0)).toBeNull();
    expect(dueDateTone(inDays(-2), "completed", 3)).toBeNull();
    expect(dueDateTone(null, "started", 3)).toBeNull();
  });
});
