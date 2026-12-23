/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { burndownPoints } from "./burndown-points";

describe("burndownPoints", () => {
  it("leaves days to come empty while the ideal line runs to the end", () => {
    const points = burndownPoints({ "2026-12-22": 11, "2026-12-23": 7, "2026-12-24": null, "2026-12-25": null }, 11);
    expect(points.map((point) => point.current)).toEqual([11, 7, null, null]);
    expect(points[0]?.ideal).toBe(11);
    expect(points[3]?.ideal).toBe(0);
  });

  it("keeps a real zero on a finished sprint", () => {
    const points = burndownPoints({ "2026-12-01": 2, "2026-12-02": 1, "2026-12-03": 0 }, 2);
    expect(points.map((point) => point.current)).toEqual([2, 1, 0]);
  });
});
