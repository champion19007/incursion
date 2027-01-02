// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { isProjectListPage, phoneParent, phoneTabs, showsWorkspaceBar } from "./phone-tabs";

const active = (pathname: string, userId?: string) =>
  phoneTabs("demo", userId)
    .filter((tab) => tab.isActive(pathname))
    .map((tab) => tab.key);

describe("phone tabs", () => {
  it("highlights one tab, and none on the pages the menu leads to", () => {
    expect(active("/demo/")).toEqual(["home"]);
    expect(active("/demo/notifications/")).toEqual(["inbox"]);
    expect(active("/demo/projects/p1/issues/")).toEqual([]);
    expect(active("/demo/profile/u1/activity", "u1")).toEqual(["your-work"]);
  });

  it("leaves out My work until the person has loaded", () => {
    expect(phoneTabs("demo", undefined).map((tab) => tab.key)).toEqual(["home", "inbox"]);
  });
});

describe("phone title bar", () => {
  it("leads back from the pages under them", () => {
    expect(
      ["/demo/", "/demo/projects/", "/demo/profile/u1/assigned", "/demo/analytics/overview/"].map(phoneParent)
    ).toEqual(Array(4).fill(undefined));
    expect(phoneParent("/demo/projects/p1/issues/")).toBe("/demo/projects/");
    expect(phoneParent("/demo/projects/p1/cycles/c1")).toBe("/demo/projects/p1/cycles/");
    expect(phoneParent("/demo/projects/p1/archives/issues/")).toBe("/demo/projects/p1/issues/");
    expect(phoneParent("/demo/browse/WEB-12/")).toBe("/demo/projects/");
    expect(phoneParent("/demo/reviews/r1/")).toBe("/demo/reviews/");
  });

  it("keeps the workspace bar where the page has no title bar", () => {
    expect(["/demo/", "/demo/agent/", "/demo/docs/", "/demo/docs/library/"].every(showsWorkspaceBar)).toBe(true);
    expect(["/demo/projects/", "/demo/notifications/", "/demo/docs/pages/d1/"].some(showsWorkspaceBar)).toBe(false);
  });

  it("gives tabs to a project's lists only", () => {
    expect(isProjectListPage("/demo/projects/p1/modules/")).toBe(true);
    expect(isProjectListPage("/demo/projects/p1/modules/m1")).toBe(false);
    expect(isProjectListPage("/demo/projects/")).toBe(false);
  });
});
