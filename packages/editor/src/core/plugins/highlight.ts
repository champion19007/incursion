/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { PluginKey } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";

type NodeHighlightState = {
  highlightedNodeId: string | null;
  decorations: DecorationSet;
};

export const nodeHighlightPluginKey = new PluginKey<NodeHighlightState>("nodeHighlight");
