// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { expect, it } from "vitest";
import { parsePatch } from "./diff";

it("numbers the lines of a patch and counts what it leaves out", () => {
  const patch = [
    "@@ -3,3 +3,4 @@ export const a",
    " one",
    "-two",
    "+2",
    "+two and a half",
    " three",
    "@@ -20 +21 @@",
    "-old",
    "+new",
    "\\ No newline at end of file",
  ].join("\n");
  expect(parsePatch(patch)).toEqual([
    { kind: "gap", text: "2 unchanged lines" },
    { kind: "same", before: 3, after: 3, text: "one" },
    { kind: "removed", before: 4, text: "two" },
    { kind: "added", after: 4, text: "2" },
    { kind: "added", after: 5, text: "two and a half" },
    { kind: "same", before: 5, after: 6, text: "three" },
    { kind: "gap", text: "14 unchanged lines" },
    { kind: "removed", before: 20, text: "old" },
    { kind: "added", after: 21, text: "new" },
  ]);
});

it("starts a new file at its first line", () => {
  expect(parsePatch("@@ -0,0 +1,1 @@\n+hello")).toEqual([{ kind: "added", after: 1, text: "hello" }]);
});
