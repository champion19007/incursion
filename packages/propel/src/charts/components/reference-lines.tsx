/**
 * Copyright (c) 2026-present Incursion contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ReferenceLine } from "recharts";

/** Dashed lines across the plot, named inside it: the first on the left, the next on the right, so close ones never overlap. */
export const renderReferenceLines = (lines: { value: number; label: string }[] | undefined) =>
  lines?.map(({ value, label }, index) => (
    <ReferenceLine
      key={label}
      y={value}
      stroke="var(--text-color-secondary)"
      strokeWidth={1.5}
      strokeDasharray="6 4"
      ifOverflow="extendDomain"
      label={{
        value: label,
        position: index % 2 === 0 ? "insideBottomLeft" : "insideBottomRight",
        className: "fill-secondary text-11",
      }}
    />
  ));
