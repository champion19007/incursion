/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */
import type { ISvgIcons } from "../type";

export function PlaneLogo({ width = "48", height = "48", className, color = "currentColor", ...props }: ISvgIcons) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 48 48"
      fill={color}
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Friday"
      {...props}
    >
      {/* Friday's "F" mark, matching the app icon (public/qwertyqas-icon.svg). */}
      <path
        d="M16 40V9h19M16 24h14"
        fill="none"
        stroke={color}
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
