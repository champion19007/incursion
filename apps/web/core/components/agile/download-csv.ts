// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { agileService } from "@/services/agile.service";
import type { AgileFilters } from "@/services/agile.service";

/** Hands a file made in the browser to the person's downloads. */
export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves a planning list as it is filtered now, for a spreadsheet. */
export const downloadCsv = async (workspaceSlug: string, projectId: string, filters: AgileFilters) =>
  saveFile(await agileService.exportCsv(workspaceSlug, projectId, filters), "work-items.csv");
