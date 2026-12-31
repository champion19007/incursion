/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IWorkItemFilterInstance } from "@incursion/shared-state";
import type { EIssuesStoreType } from "@incursion/types";
// local imports
import { useWorkItemFilters } from "./use-work-item-filters";

/** The filters of one list, such as one project's. */
export const useWorkItemFilterInstance = (
  entityType: EIssuesStoreType,
  entityId: string | undefined
): IWorkItemFilterInstance | undefined => {
  const { getFilter } = useWorkItemFilters();
  return entityId ? getFilter(entityType, entityId) : undefined;
};
