/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */
import type { ISvgIcons } from "../type";

// The Incursion mark: a solid world in front of a faint one, with a thin gap between them. Both take the
// text colour, so the mark is black in light mode and white in dark mode.
// The crescent is the back circle (56,56 r34) minus a circle around the front one (40,40 r33).
export const INCURSION_CRESCENT = "M69.23 24.68A34 34 0 1 1 24.68 69.23A33 33 0 0 0 69.23 24.68Z";

export function IncursionLogo({ width = "48", height = "48", className, ...props }: ISvgIcons) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="8 8 86 86"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Incursion"
      {...props}
    >
      <path fill="currentColor" fillOpacity="0.45" d={INCURSION_CRESCENT} />
      <circle cx="40" cy="40" r="28" fill="currentColor" />
    </svg>
  );
}
