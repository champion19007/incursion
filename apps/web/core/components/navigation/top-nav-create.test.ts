// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { describe, expect, it } from "vitest";
import { topNavCreateMenu } from "./top-nav-create";
import type { TTopNavCreateInput } from "./top-nav-create";

const member: TTopNavCreateInput = {
  pathname: "/acme/projects/p1/issues",
  params: { projectId: "p1" },
  isWorkspaceMember: true,
  isWorkspaceAdmin: false,
  hasJoinedProjects: true,
};
const kinds = (input: TTopNavCreateInput) => topNavCreateMenu(input).items.map((item) => item.kind);

describe("topNavCreateMenu", () => {
  it("labels the main part after the page", () => {
    expect(topNavCreateMenu(member).primary).toEqual({ kind: "work_item", label: "New work item", disabled: false });
    const cycles = topNavCreateMenu({ ...member, pathname: "/acme/projects/p1/cycles" });
    expect(cycles.primary).toMatchObject({ kind: "cycle", label: "New cycle" });
  });

  it("disables the main part for guests and for members without a project", () => {
    expect(topNavCreateMenu({ ...member, isWorkspaceMember: false }).primary.disabled).toBe(true);
    expect(topNavCreateMenu({ ...member, hasJoinedProjects: false }).primary.disabled).toBe(true);
  });

  it("lists project items only for the features the project has on", () => {
    expect(kinds(member)).toEqual(["work_item", "project"]);
    expect(kinds({ ...member, project: { cycle_view: true, page_view: true } })).toEqual([
      "work_item",
      "cycle",
      "page",
      "project",
    ]);
  });

  it("offers invite only to workspace admins", () => {
    expect(kinds({ ...member, isWorkspaceAdmin: true })).toContain("invite");
    expect(kinds(member)).not.toContain("invite");
  });

  it("offers nothing to a guest", () => {
    expect(kinds({ ...member, isWorkspaceMember: false })).toEqual([]);
  });

  it("hints the Power-K keys", () => {
    const items = topNavCreateMenu({ ...member, project: { cycle_view: true } }).items;
    expect(items.find((item) => item.kind === "work_item")?.keys).toBe("c");
    expect(items.find((item) => item.kind === "cycle")?.keys).toBe("nc");
  });
});
