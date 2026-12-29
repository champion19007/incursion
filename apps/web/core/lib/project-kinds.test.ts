// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { EVERY_TOOL, identifierFrom, kindFeatures, kindTools } from "./project-kinds";

describe("project kinds", () => {
  it("shows the tools it switches on", () => {
    expect(kindFeatures("product")).toMatchObject({ cycle_view: true, issue_views_view: true, agile_view: false });
    expect(kindTools("product")).toEqual(["items", "cycles", "views", "intake"]);
    expect(kindFeatures("list")).toMatchObject({ cycle_view: false, issue_views_view: false });
    expect(kindTools("list")).toEqual(["items", "intake"]);
  });

  it("leaves every switch at the server's own default, on, for everything", () => {
    expect(kindFeatures("all")).toEqual({});
    expect(kindTools("all")).toEqual(EVERY_TOOL);
  });

  it("always has an identifier the server accepts", () => {
    expect(identifierFrom("Mobile app")).toBe("MOBILEAPP");
    expect(identifierFrom("Website relaunch 2027")).toBe("WEBSITEREL");
    expect(identifierFrom("新しい")).toBe("PROJECT");
  });
});
