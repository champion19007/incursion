/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { clsx } from "clsx";
import type { ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Matches custom typography classes: text-h1-semibold, text-body-md-regular, text-caption-xs-medium, etc.
const isCustomTypography = (value: string) =>
  /^(h[1-6]|body-(xs|sm|md)|caption-(xs|sm|md))-(regular|medium|semibold|bold)$/.test(value);

// Matches custom font size classes: text-9, text-10, text-11, text-12, text-13, text-14, text-16, text-18, text-20, text-24, text-28, text-32, text-40
const isCustomFontSize = (value: string) => /^(9|10|11|12|13|14|16|18|20|24|28|32|40)$/.test(value);

const twMerge = extendTailwindMerge<"custom-typography">({
  override: {
    classGroups: {
      // Keep custom typography and custom numeric sizes out of the catch-all text-color group.
      "text-color": [{ text: [(value: string) => !isCustomFontSize(value) && !isCustomTypography(value)] }],
    },
  },
  extend: {
    classGroups: {
      "font-size": [{ text: [isCustomFontSize] }],
      "custom-typography": [{ text: [isCustomTypography] }],
    },
  },
});

/** Joins class names; when two set the same thing, the last wins. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** The pixels a rem length takes at the app's 90% scale. */
export const convertRemToPixel = (rem: number): number => rem * 0.9 * 16;
