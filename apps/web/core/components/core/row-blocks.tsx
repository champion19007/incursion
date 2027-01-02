// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ReactNode, RefObject } from "react";
import { useCallback, useState } from "react";
import { observer } from "mobx-react";
import { useIntersectionObserver } from "@/hooks/use-intersection-observer";

/** Rows drawn together: more than a tall screen shows, few enough to draw without a pause. */
const SIZE = 50;

type TBlock = {
  root: RefObject<HTMLDivElement | null>;
  as: "div" | "tbody";
  /** Pixels kept for the rows until they are drawn. */
  height: number;
  startsDrawn: boolean;
  children: () => ReactNode;
};

/** Empty until it comes within a screen of view. It then stays, so opened sub-items are not closed by scrolling. */
function Block({ root, as: Tag, height, startsDrawn, children }: TBlock) {
  const [isDrawn, setIsDrawn] = useState(startsDrawn);
  const [element, setElement] = useState<HTMLElement | null>(null);
  const draw = useCallback(() => setIsDrawn(true), []);
  useIntersectionObserver(root, isDrawn ? null : element, draw, "100% 0% 100% 0%");
  if (isDrawn) return <Tag>{children()}</Tag>;
  // A table part has no height of its own, so a cell holds the room there.
  return (
    <Tag ref={setElement} style={{ height }}>
      {Tag === "tbody" && (
        <tr aria-hidden="true">
          {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- an empty cell, not a control */}
          <td colSpan={100} style={{ height }} />
        </tr>
      )}
    </Tag>
  );
}

type Props = {
  ids: string[];
  /** The element that scrolls. */
  root: RefObject<HTMLDivElement | null>;
  rowHeight: number;
  as?: "div" | "tbody";
  children: (id: string, index: number) => ReactNode;
};

/**
 * A list of any length, drawn a block at a time as it is scrolled. Each row costs listeners and a
 * watcher even while it is off screen, which kept a list of 5,000 from opening for seconds.
 */
export const RowBlocks = observer(function RowBlocks({ ids, root, rowHeight, as = "div", children }: Props) {
  const blocks = Array.from({ length: Math.ceil(ids.length / SIZE) }, (_, block) => {
    const start = block * SIZE;
    const rows = ids.slice(start, start + SIZE);
    return (
      // oxlint-disable-next-line react/no-array-index-key -- a block is its place in the list
      <Block key={block} root={root} as={as} height={rows.length * rowHeight} startsDrawn={block === 0}>
        {() => rows.map((id, index) => children(id, start + index))}
      </Block>
    );
  });
  return <>{blocks}</>;
});
