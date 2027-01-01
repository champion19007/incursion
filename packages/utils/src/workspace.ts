/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// package imports
import type { IWorkspace } from "@incursion/types";

export const orderWorkspacesList = (workspaces: IWorkspace[]): IWorkspace[] =>
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is newer than some browsers we support
  [...workspaces].sort((a, b) => a.name.localeCompare(b.name));
