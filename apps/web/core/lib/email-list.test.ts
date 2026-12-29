// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { takeDraft } from "./email-list";

const take = (draft: string, emails: string[] = []) => takeDraft({ emails, draft });

describe("takeDraft", () => {
  it("reads addresses however they were pasted", () => {
    expect(take("a@example.com, b@example.com;c@example.com\nd@example.com e@example.com").emails).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com",
      "d@example.com",
      "e@example.com",
    ]);
    expect(take("Ana Lee <ana@example.com>, Bo <bo@example.com>")).toEqual({
      emails: ["ana@example.com", "bo@example.com"],
      draft: "",
    });
  });

  it("keeps each address once, whatever its capitals", () => {
    expect(take("Ana@Example.com", ["ana@example.com"]).emails).toEqual(["ana@example.com"]);
  });

  it("leaves what is not an address to be corrected", () => {
    expect(take("ana@example, bo@example.com")).toEqual({ emails: ["bo@example.com"], draft: "ana@example" });
    expect(take("  ")).toEqual({ emails: [], draft: "" });
  });
});
