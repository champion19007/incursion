/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/** Ignores files pasted or dropped into the text. The editor does not take files. */
export const DropHandlerPlugin = (editor: Editor): Plugin =>
  new Plugin({
    key: new PluginKey("drop-handler-plugin"),
    props: {
      handlePaste: (_view, event) => {
        if (!editor.isEditable || !event.clipboardData?.files.length) return false;
        event.preventDefault();
        return true;
      },
      handleDrop: (_view, event, _slice, moved) => {
        // `moved`: a block of this doc, dragged to another place in it.
        if (!editor.isEditable || moved || !event.dataTransfer?.files.length) return false;
        event.preventDefault();
        return true;
      },
    },
  });
