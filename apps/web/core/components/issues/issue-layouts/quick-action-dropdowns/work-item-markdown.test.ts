/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { htmlToMarkdown, workItemMarkdown } from "./work-item-markdown";

describe("htmlToMarkdown", () => {
  it("keeps paragraphs, turns list items into dashes and drops other tags", () => {
    expect(
      htmlToMarkdown(
        "<p>First <strong>bold</strong> line<br>next</p><p>Second &amp; &lt;last&gt;</p><ul><li><p>one</p></li><li><p>two</p></li></ul>"
      )
    ).toBe("First bold line\nnext\n\nSecond & <last>\n\n- one\n- two");
    expect(htmlToMarkdown("<p></p>")).toBe("");
  });
});

describe("workItemMarkdown", () => {
  it("writes the heading, the details line, the description and the link", () => {
    expect(
      workItemMarkdown({
        key: "ALP-12",
        title: "Fix export",
        state: "In Progress",
        priority: "high",
        assignees: ["ana", "bo"],
        labels: ["bug"],
        dueDate: "2026-12-01",
        descriptionHtml: "<p>Broken CSV</p>",
        link: "https://app.example/ws/browse/ALP-12/",
      })
    ).toBe(
      "# ALP-12 Fix export\n\nIn Progress · High · ana, bo · bug · 2026-12-01\n\nBroken CSV\n\nhttps://app.example/ws/browse/ALP-12/"
    );
  });

  it("leaves out empty parts", () => {
    expect(
      workItemMarkdown({ key: "ALP-1", title: "T", priority: "none", assignees: [], labels: [], link: "/l" })
    ).toBe("# ALP-1 T\n\n/l");
  });
});
