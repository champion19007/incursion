/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TChartData, TModuleCompletionChartDistribution } from "@incursion/types";
import { renderFormattedDateWithoutYear } from "@incursion/utils";

/** One point per day. Days to come have no count yet (null), so the current line stops at today. */
export const burndownPoints = (
  distribution: TModuleCompletionChartDistribution,
  total: number
): TChartData<"name", "current" | "ideal">[] => {
  const days = Object.keys(distribution);
  return days.map((day, index) => ({
    name: renderFormattedDateWithoutYear(day),
    current: distribution[day],
    ideal: total * (1 - index / (days.length - 1)),
  }));
};
