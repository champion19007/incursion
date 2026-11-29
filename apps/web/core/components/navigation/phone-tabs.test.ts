// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { describe, expect, it } from "vitest";
import { phoneTabs } from "./phone-tabs";

const active = (pathname: string, userId?: string) =>
  phoneTabs("demo", userId)
    .filter((tab) => tab.isActive(pathname))
    .map((tab) => tab.key);

describe("phone tabs", () => {
  it("highlights exactly one tab, including on pages inside a section", () => {
    expect(active("/demo/")).toEqual(["home"]);
    expect(active("/demo/notifications/")).toEqual(["inbox"]);
    expect(active("/demo/projects/p1/issues/")).toEqual(["projects"]);
    expect(active("/demo/profile/u1/activity", "u1")).toEqual(["your-work"]);
  });

  it("leaves out My work until the person has loaded", () => {
    expect(phoneTabs("demo", undefined).map((tab) => tab.key)).toEqual(["home", "inbox", "projects"]);
  });
});
