/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { isEdgeBackend } from "@/edge/config";

// Moving a doc to another project and sharing a private doc are built on the edge backend.
export type TPageFlagHookArgs = {
  workspaceSlug: string;
};

export type TPageFlagHookReturnType = {
  isMovePageEnabled: boolean;
  isPageSharingEnabled: boolean;
};

export const usePageFlag = (_args: TPageFlagHookArgs): TPageFlagHookReturnType => ({
  isMovePageEnabled: isEdgeBackend,
  isPageSharingEnabled: isEdgeBackend,
});
