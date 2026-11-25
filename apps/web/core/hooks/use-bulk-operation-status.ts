/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
import { isEdgeBackend } from "@/edge/config";

/** Selecting several work items to edit at once: on edge, inside a project (the bulk edit is per project). */
export const useBulkOperationStatus = () => {
  const { projectId } = useParams();
  return isEdgeBackend && !!projectId;
};
