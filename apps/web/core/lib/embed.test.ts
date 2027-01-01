// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { embedOf } from "@incursion/utils";

const LOOM = "0281766fa2d04bb788eaf19e65135184";
const FIGMA = "BAZsTPbh6W1r66BdoAbCde";

describe("embedOf", () => {
  it.each([
    [
      `https://www.figma.com/design/${FIGMA}/Home?node-id=0-3`,
      `https://embed.figma.com/design/${FIGMA}/Home?node-id=0-3&embed-host=incursion`,
    ],
    [`https://figma.com/board/${FIGMA}`, `https://embed.figma.com/board/${FIGMA}?embed-host=incursion`],
    [`https://www.loom.com/share/${LOOM}?sid=1`, `https://www.loom.com/embed/${LOOM}`],
    [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90",
    ],
    ["https://youtu.be/dQw4w9WgXcQ?t=1m30s", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://m.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
  ])("shows %s", (link, src) => {
    expect(embedOf(link)?.src).toBe(src);
  });

  it.each([
    "https://www.figma.com/pricing",
    "https://figma.com.evil.example/design/BAZsTPbh6W1r66BdoAbCde",
    "https://www.youtube.com/@channel",
    "https://youtu.be/../../evil",
    "http://www.loom.com/share/0281766fa2d04bb788eaf19e65135184",
    "javascript:alert(1)",
    "not a link",
  ])("leaves %s as a link", (link) => {
    expect(embedOf(link)).toBeNull();
  });
});
