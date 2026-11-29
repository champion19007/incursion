/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { sumPoints } from "./points";

describe("sumPoints", () => {
  it("adds the estimated sub-items and skips the rest", () => {
    expect(sumPoints(["3", undefined, "5", null, "", "1"])).toBe(9);
    expect(sumPoints(["0.1", "0.2"])).toBe(0.3);
    expect(sumPoints(["0"])).toBe(0);
  });

  it("is undefined when nothing is estimated", () => {
    expect(sumPoints([])).toBeUndefined();
    expect(sumPoints([undefined, null, " "])).toBeUndefined();
    expect(sumPoints(["XL"])).toBeUndefined();
  });
});
