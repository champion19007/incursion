/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

/** Rich-text HTML to plain Markdown. Lossy on purpose: list items become "- ", paragraphs stay apart, other tags go. */
export const htmlToMarkdown = (html: string): string =>
  html
    .replaceAll(/<li[^>]*>\s*(<p[^>]*>)?/gi, "\n- ")
    .replaceAll(/(<\/p>\s*)?<\/li>/gi, "")
    .replaceAll(/<br\s*\/?>/gi, "\n")
    .replaceAll(/<\/(p|h[1-6]|blockquote|pre)>/gi, "\n\n")
    .replaceAll(/<\/(ul|ol|div)>/gi, "\n")
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll(/&(lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity])
    .replaceAll("&amp;", "&")
    .replaceAll(/[ \t]+\n/g, "\n")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();

export type TWorkItemMarkdownInput = {
  key: string;
  title: string;
  state?: string;
  priority?: string;
  assignees: string[];
  labels: string[];
  dueDate?: string | null;
  descriptionHtml?: string;
  link: string;
};

/** "# ALP-12 Title", a "State · Priority · Assignees · Labels · Due date" line, the description, then the link. */
export const workItemMarkdown = (item: TWorkItemMarkdownInput): string => {
  const priority =
    item.priority && item.priority !== "none" ? item.priority[0].toUpperCase() + item.priority.slice(1) : "";
  const meta = [item.state, priority, item.assignees.join(", "), item.labels.join(", "), item.dueDate]
    .filter(Boolean)
    .join(" · ");
  return [`# ${item.key} ${item.title}`, meta, htmlToMarkdown(item.descriptionHtml ?? ""), item.link]
    .filter(Boolean)
    .join("\n\n");
};
