/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { checklistProgress, sortOrderForMove } from "./helper";

const items = [
  { id: "a", sort_order: 100, done: true },
  { id: "b", sort_order: 200, done: false },
  { id: "c", sort_order: 300, done: false },
];

describe("checklist helpers", () => {
  it("counts ticked items", () => {
    expect(checklistProgress(items)).toBe("1 / 3");
    expect(checklistProgress([])).toBe("0 / 0");
  });

  it("puts a moved item where the target was", () => {
    // Down: after the target.
    expect(sortOrderForMove(items, "a", "b")).toBe(250);
    expect(sortOrderForMove(items, "a", "c")).toBe(300 + 65_535);
    // Up: before the target.
    expect(sortOrderForMove(items, "c", "b")).toBe(150);
    expect(sortOrderForMove(items, "c", "a")).toBe(100 - 65_535);
    expect(sortOrderForMove(items, "a", "a")).toBeUndefined();
    expect(sortOrderForMove(items, "a", "gone")).toBeUndefined();
  });
});
