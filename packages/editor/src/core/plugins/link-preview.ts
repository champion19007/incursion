// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EMBED_FRAME, embedOf } from "@incursion/utils";
import type { TEmbed } from "@incursion/utils";
import { CORE_EXTENSIONS } from "@/constants/extension";

/** The link a paragraph consists of, or null when it says anything else too. */
const onlyLink = (paragraph: Node): string | null => {
  let href: string | null = null;
  let mixed = false;
  paragraph.forEach((child) => {
    if (child.isText && !child.text?.trim()) return;
    const link = child.marks.find((mark) => mark.type.name === CORE_EXTENSIONS.CUSTOM_LINK)?.attrs.href as string;
    if (!link || (href && href !== link)) mixed = true;
    else href = link;
  });
  return mixed ? null : href;
};

/** Closed until the reader opens it, so the other site hears nothing from people who only read the page. */
const preview = ({ name, src }: TEmbed) => {
  const details = document.createElement("details");
  details.className = "link-preview not-prose";
  const summary = document.createElement("summary");
  summary.textContent = `Preview from ${name}`;
  details.append(summary);
  details.addEventListener("toggle", () => {
    if (!details.open || details.querySelector("iframe")) return;
    const frame = document.createElement("iframe");
    frame.title = `Preview from ${name}`;
    frame.allow = EMBED_FRAME.allow;
    frame.setAttribute("sandbox", EMBED_FRAME.sandbox);
    frame.referrerPolicy = EMBED_FRAME.referrerPolicy;
    frame.src = src;
    details.append(frame);
  });
  return details;
};

const previews = (doc: Node) => {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== CORE_EXTENSIONS.PARAGRAPH) return !node.isTextblock;
    const href = onlyLink(node);
    const embed = href && embedOf(href);
    if (embed)
      found.push(
        Decoration.widget(pos + node.nodeSize, () => preview(embed), {
          // The same key keeps an open preview open while the text around it changes.
          key: `link-preview-${embed.src}`,
          side: -1,
          ignoreSelection: true,
          stopEvent: () => true,
        })
      );
    return false;
  });
  return DecorationSet.create(doc, found);
};

/** Shows a preview under a Figma, Loom or YouTube link that has a line to itself. Nothing is added to the text. */
export const LinkPreviewPlugin = () => {
  const key = new PluginKey<DecorationSet>("linkPreview");
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, { doc }) => previews(doc),
      apply: (transaction, shown) => (transaction.docChanged ? previews(transaction.doc) : shown),
    },
    props: { decorations: (state) => key.getState(state) },
  });
};
