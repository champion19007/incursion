/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { mergeDocuments } from "@incursion/editor/lib";

const text = (...lines: string[]) => ({
  type: "doc",
  content: lines.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});
const linesOf = (doc: ReturnType<typeof mergeDocuments>) => doc.content.content.map((node) => node.textContent);

describe("two people editing one description", () => {
  it("keeps both people's lines and words", () => {
    const base = text("Goal", "Steps");
    expect(linesOf(mergeDocuments(base, text("Goal", "Steps", "mine"), text("theirs", "Goal", "Steps")))).toEqual([
      "theirs",
      "Goal",
      "Steps",
      "mine",
    ]);
    expect(linesOf(mergeDocuments(text("Ship it"), text("Ship it today"), text("Please Ship it")))).toEqual([
      "Please Ship it today",
    ]);
  });

  it("takes the other text as it is when nothing was typed here", () => {
    const base = text("Goal", "Steps");
    expect(linesOf(mergeDocuments(base, base, text("Goal")))).toEqual(["Goal"]);
  });
});
