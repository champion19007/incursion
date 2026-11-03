/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { isAxiosError } from "axios";

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

export function timeTrackingError(error: unknown): string {
  if (isAxiosError(error)) {
    const data: unknown = error.response?.data;
    if (data && typeof data === "object") {
      const messages = Object.values(data)
        .flat()
        .filter((value): value is string => typeof value === "string");
      if (messages.length) return messages.join(" ");
    }
  }
  return "Time tracking could not be updated. Please try again.";
}

export const timeInputClass =
  "w-full rounded border border-strong bg-surface-1 px-3 py-2 text-sm text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong";
export const timeButtonClass =
  "rounded border border-strong px-3 py-2 text-sm font-medium text-primary hover:bg-layer-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong disabled:cursor-not-allowed disabled:opacity-50";
