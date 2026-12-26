// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { senderDomain } from "./customers";

describe("senderDomain", () => {
  it("reads the sender of a work item made from an email", () => {
    expect(senderDomain("<p>From: Ann Lee &lt;ann@Acme.com&gt;</p><p>Hello</p>")).toBe("acme.com");
    expect(senderDomain("<p>From: ann@acme.co.uk</p>")).toBe("acme.co.uk");
    // As the editor saves it, with the address made a link.
    expect(
      senderDomain('<p class="x">From: Ann &lt;<a href="mailto:ann@acme.com">ann@acme.com</a>&gt;</p><p>Hi</p>')
    ).toBe("acme.com");
  });

  it("finds none in other descriptions", () => {
    for (const html of [undefined, "", "<p></p>", "<p>Mail ann@acme.com</p>", "<p>Hi</p><p>From: ann@acme.com</p>"])
      expect(senderDomain(html)).toBeUndefined();
  });
});
