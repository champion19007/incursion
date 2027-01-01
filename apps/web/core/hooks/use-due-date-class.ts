/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TStateGroups } from "@incursion/types";
import { dueDateTone } from "@incursion/utils";
import { useProject } from "@/hooks/store/use-project";

/**
 * The text colour for a work item's due date: red when overdue, amber when due within the
 * project's "due soon" days (Project settings > General), nothing otherwise.
 */
export const useDueDateClass = (
  projectId: string | null | undefined,
  date: string | Date | null | undefined,
  stateGroup: TStateGroups | undefined
) => {
  const { getProjectById } = useProject();
  const soonDays = projectId ? (getProjectById(projectId)?.due_soon_days ?? 0) : 0;
  const tone = dueDateTone(date, stateGroup, soonDays);
  return tone === "overdue" ? "text-danger-primary" : tone === "soon" ? "text-warning-primary" : "";
};
