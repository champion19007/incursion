/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TPageExtended = {
  /** What a private doc's owner shared with the current user (edge backend). */
  shared_access?: "view" | "edit" | null;
};
