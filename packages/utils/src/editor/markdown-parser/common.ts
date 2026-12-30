/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Text as MDASTText } from "mdast";

/** A piece of plain text in a Markdown tree. */
export const createTextNode = (value: string): MDASTText => ({
  type: "text",
  value,
});
