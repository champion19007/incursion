// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Rich-text (description_html / body_html) is rejected at the write boundary when it carries active
// content, so a payload sent straight to the REST/MCP API cannot be stored for a future renderer to
// execute. Legitimate editor output must always pass.

import { describe, expect, it } from "vitest";
import { html, InvalidField } from "../src/workspace/sync/validate";
import { expectRejected, op, setupProject, uuid } from "./sync-helpers";

const parse = html(100_000);
const accepts = (value: string) => expect(parse(value, "description_html")).toBe(value);
const rejects = (value: string) => expect(() => parse(value, "description_html")).toThrow(InvalidField);

describe("html() write-boundary sanitisation", () => {
  it("rejects active content the editor never emits", () => {
    rejects("<script>alert(1)</script>");
    rejects("<p>hi</p><script src=//evil>x</script>");
    rejects('<img src=x onerror="alert(document.domain)">');
    rejects("<img src=x onerror=alert(1)>");
    rejects("<img/src=x/onerror=alert(1)>");
    rejects('<img src="x"onerror=alert(1)>');
    rejects('<a href="javascript:alert(1)">x</a>');
    rejects("<a href='vbscript:msgbox(1)'>x</a>");
    rejects("<iframe src=//evil></iframe>");
    rejects("<svg><style>@import '//evil'</style></svg>");
    rejects("<object data=//evil></object>");
    rejects("<form action=//evil></form>");
  });

  it("accepts the formatting the editor produces", () => {
    accepts("<p>Hello <strong>world</strong> and <em>friends</em></p>");
    accepts('<a href="https://example.com" rel="noopener">link</a>');
    accepts("<ul><li>one</li><li>two</li></ul>");
    accepts('<a href="https://example.com/one=1/online=yes" title="on=off">link</a>');
    accepts("<p>code: <code>onLoad()</code></p>");
    accepts("");
  });

  it("does not mistake prose for a tag (no false positives)", () => {
    accepts("<p>is the demo online=yes or no?</p>");
    accepts("<p>check if 5 < 10 and online=yes before you action=submit</p>");
    accepts("<p>email me on monday =)</p>");
  });

  it("rejects a malicious description straight through the sync/REST path", async () => {
    const p = await setupProject();
    expectRejected(
      await p.run(
        p.member,
        op("work_item", "create", uuid(), {
          project_id: p.projectId,
          name: "pwn",
          description_html: "<img src=x onerror=alert(document.domain)>",
        })
      ),
      400,
      "invalid_field"
    );
  });
});
