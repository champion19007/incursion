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
      aria-label="Qwertyqas"
      {...props}
    >
      <circle cx="23" cy="23" r="15" fill="none" stroke={color} strokeWidth="5" />
      <path d="m29 29 12 12" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
