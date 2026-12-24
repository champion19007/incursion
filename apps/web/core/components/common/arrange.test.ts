// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { place } from "./arrange";

describe("place", () => {
  const areas = [["a", "b", "c"], ["d"]];

  it("moves within an area, both ways", () => {
    expect(place(areas, "a", 0, 2)).toEqual([["b", "a", "c"], ["d"]]);
    expect(place(areas, "c", 0, 0)).toEqual([["c", "a", "b"], ["d"]]);
    expect(place(areas, "b", 0, 1)).toEqual(areas);
  });

  it("moves to another area, and adds a hidden part at the end", () => {
    expect(place(areas, "b", 1, 0)).toEqual([
      ["a", "c"],
      ["b", "d"],
    ]);
    expect(place(areas, "new", 1)).toEqual([
      ["a", "b", "c"],
      ["d", "new"],
    ]);
  });

  it("hides", () => {
    expect(place(areas, "d", -1)).toEqual([["a", "b", "c"], []]);
  });
});
