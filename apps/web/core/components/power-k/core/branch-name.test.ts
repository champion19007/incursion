/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { branchName } from "./branch-name";

describe("branchName", () => {
  it("makes a git branch name from the key and title, as Linear does", () => {
    expect(branchName("LCH-12", "Fix the export (CSV & Excel)!")).toBe("lch-12-fix-the-export-csv-excel");
    expect(branchName("LCH-7", "")).toBe("lch-7");
    expect(branchName("LCH-9", "a".repeat(100))).toHaveLength(60);
    expect(branchName("LCH-9", `${"word ".repeat(20)}`).endsWith("-")).toBe(false);
  });
});
