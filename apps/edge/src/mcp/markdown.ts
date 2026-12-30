// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// AI tools write Markdown. Work items and comments store HTML; a page is a Yjs document in the
// editor's own shape (Tiptap names, packages/editor/src/core/constants/extension.ts). The editor
// drops nodes its schema does not allow, so only shapes it accepts are written here.

import MarkdownIt from "markdown-it";
import * as Y from "yjs";

// Raw HTML in the text is escaped and script links are refused by markdown-it itself. Tables and
// images stay as text: the page writer below does not build them.
const md = new MarkdownIt({ html: false }).disable(["table", "image"]);

/** Markdown from an app or the AI, as the HTML the editor stores. */
export const markdownToHtml = (text: string) => md.render(text).trim() || "<p></p>";

/** Markdown as HTML; text that already starts with a tag is kept as it is. */
export const richText = (text: string) => (/^\s*<[a-z]/i.test(text) ? text : markdownToHtml(text));

type TAttributes = Record<string, string | number | null>;
type TRun = { insert: string; attributes: Record<string, object> };
/** A block, or the text runs inside one. */
type TNode = { name: string; attrs?: TAttributes; children: (TNode | TRun[])[] };

const BLOCKS: Record<string, string> = {
  paragraph: "paragraph",
  heading: "heading",
  bullet_list: "bulletList",
  ordered_list: "orderedList",
  list_item: "listItem",
  blockquote: "blockquote",
};
const MARKS: Record<string, string> = { strong: "bold", em: "italic", s: "strike", link: "link" };

const inline = (tokens: ReturnType<typeof md.parse>): TNode["children"] => {
  const out: TNode["children"] = [];
  const marks = new Map<string, object>();
  for (const token of tokens) {
    const mark = MARKS[token.type.replace(/_(open|close)$/, "")];
    if (mark) {
      if (token.nesting === 1) marks.set(mark, mark === "link" ? { href: token.attrGet("href") } : {});
      else marks.delete(mark);
    } else if (token.type === "hardbreak") out.push({ name: "hardBreak", children: [] });
    else {
      const insert = token.type === "softbreak" ? " " : token.content;
      if (!insert) continue;
      // The editor's inline code excludes every other mark.
      const run = { insert, attributes: token.type === "code_inline" ? { code: {} } : Object.fromEntries(marks) };
      const last = out.at(-1);
      if (Array.isArray(last)) last.push(run);
      else out.push([run]);
    }
  }
  return out;
};

const blocks = (text: string): TNode[] => {
  const root: TNode = { name: "doc", children: [] };
  const open = [root];
  for (const token of md.parse(text, {})) {
    const parent = open.at(-1)!;
    const name = BLOCKS[token.type.replace(/_(open|close)$/, "")];
    if (name && token.nesting === 1) {
      const node: TNode = { name, children: [] };
      if (name === "heading") node.attrs = { level: Number(token.tag.slice(1)) };
      if (name === "orderedList") node.attrs = { start: Number(token.attrGet("start") ?? 1) };
      parent.children.push(node);
      open.push(node);
    } else if (name) {
      const first = parent.children[0];
      // A list item starts with a paragraph and a quote is never empty in the editor's schema.
      if (
        name === "listItem"
          ? !first || Array.isArray(first) || first.name !== "paragraph"
          : name === "blockquote" && !first
      )
        parent.children.unshift({ name: "paragraph", children: [] });
      open.pop();
    } else if (token.type === "inline") parent.children.push(...inline(token.children ?? []));
    else if (token.type === "hr") parent.children.push({ name: "horizontalRule", children: [] });
    else if (token.type === "fence" || token.type === "code_block") {
      parent.children.push({
        name: "codeBlock",
        attrs: { language: token.info.trim().split(/\s+/)[0] || null },
        children: [[{ insert: token.content.replace(/\n$/, ""), attributes: {} }]],
      });
    }
  }
  return root.children.length ? (root.children as TNode[]) : [{ name: "paragraph", children: [] }];
};

const toYjs = (node: TNode): Y.XmlElement => {
  const element = new Y.XmlElement<TAttributes>(node.name);
  for (const [key, value] of Object.entries(node.attrs ?? {})) element.setAttribute(key, value);
  element.insert(
    0,
    node.children.map((child) => {
      if (!Array.isArray(child)) return toYjs(child);
      const text = new Y.XmlText();
      text.applyDelta(child.filter((run) => run.insert));
      return text;
    })
  );
  return element as Y.XmlElement;
};

/**
 * The Yjs update that sets a page's title and/or body on top of its stored state. It is merged like
 * any other edit, so someone typing in the page at the same time loses nothing they add.
 */
export const pageUpdate = (
  state: Uint8Array | null,
  change: { title?: string; content?: string; append?: boolean }
): Uint8Array => {
  const doc = new Y.Doc();
  if (state) Y.applyUpdate(doc, state);
  const before = Y.encodeStateVector(doc);
  doc.transact(() => {
    if (change.title !== undefined) {
      const title = doc.getXmlFragment("title");
      title.delete(0, title.length);
      const text = [{ insert: change.title, attributes: {} }];
      title.insert(0, [toYjs({ name: "heading", attrs: { level: 1 }, children: [text] })]);
    }
    if (change.content !== undefined) {
      const body = doc.getXmlFragment("default");
      if (!change.append) body.delete(0, body.length);
      body.insert(body.length, blocks(change.content).map(toYjs));
    }
  });
  return Y.encodeStateAsUpdate(doc, before);
};
