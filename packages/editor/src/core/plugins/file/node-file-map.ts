/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { CORE_EXTENSIONS } from "@incursion/utils";
// extensions
import type { ImageExtensionStorage } from "@/extensions/image";

export type NodeFileMapType = Partial<
  Record<CORE_EXTENSIONS, { fileSetName: Extract<keyof ImageExtensionStorage, "deletedImageSet"> }>
>;

/** The blocks that hold a stored file, and where each remembers the files deleted while editing. */
export const NODE_FILE_MAP: NodeFileMapType = {
  [CORE_EXTENSIONS.IMAGE]: { fileSetName: "deletedImageSet" },
  [CORE_EXTENSIONS.CUSTOM_IMAGE]: { fileSetName: "deletedImageSet" },
};
