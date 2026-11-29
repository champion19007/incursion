/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Total of the estimate values given, or undefined when none of them is a number. */
export const sumPoints = (values: (string | null | undefined)[]) => {
  const numbers = values
    .filter((value) => value !== null && value !== undefined && value.trim() !== "")
    .map(Number)
    .filter(Number.isFinite);
  if (numbers.length === 0) return undefined;
  // Two decimals, so 0.1 + 0.2 reads as 0.3.
  return Math.round(numbers.reduce((total, value) => total + value, 0) * 100) / 100;
};
