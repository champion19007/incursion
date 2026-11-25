/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { dueDateTone } from "@plane/utils";

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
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
