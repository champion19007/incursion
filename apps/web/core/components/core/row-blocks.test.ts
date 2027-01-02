// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RowBlocks } from "./row-blocks";

const draw = (count: number) =>
  renderToStaticMarkup(
    createElement(RowBlocks, {
      ids: Array.from({ length: count }, (_, n) => `item-${n}`),
      root: { current: null },
      rowHeight: 10,
      // oxlint-disable-next-line react/no-children-prop -- the children are a function, and this file is not JSX
      children: (id: string, index: number) => createElement("i", { key: id }, `${id} at ${index}`),
    })
  );

describe("a long list", () => {
  it("draws only its first rows, and keeps room for all the others", () => {
    const html = draw(5020);
    expect(html.match(/<i>/g)).toHaveLength(50);
    expect(html).toContain("item-49 at 49");
    const room = [...html.matchAll(/height:(\d+)px/g)].map(([, height]) => Number(height));
    expect(room).toHaveLength(100);
    expect(room.reduce((total, height) => total + height, 0)).toBe((5020 - 50) * 10);
  });

  it("draws a short list in full, and nothing for an empty one", () => {
    expect(draw(50).match(/<i>/g)).toHaveLength(50);
    expect(draw(50)).not.toContain("height");
    expect(draw(0)).toBe("");
  });
});
