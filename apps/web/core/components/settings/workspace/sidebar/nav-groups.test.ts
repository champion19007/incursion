/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { GROUPED_PROFILE_SETTINGS, GROUPED_WORKSPACE_SETTINGS, WORKSPACE_SETTINGS } from "@plane/constants";
import { getSettingsNavHref, SETTINGS_NAV_GROUPS } from "./nav-groups";

const newHrefs = SETTINGS_NAV_GROUPS.flatMap((group) => group.items).map((item) =>
  getSettingsNavHref(item, "acme", "p1")
);

describe("SETTINGS_NAV_GROUPS", () => {
  it("has the three groups in order", () => {
    expect(SETTINGS_NAV_GROUPS.map((group) => group.label)).toEqual([
      "Your account",
      "Workspace",
      "Features and workflow",
    ]);
  });

  it("lists every route of the old workspace settings menu exactly once", () => {
    const oldHrefs = Object.values(GROUPED_WORKSPACE_SETTINGS)
      .flat()
      .map((item) => `/acme${item.href}/`);
    expect(oldHrefs.length).toBeGreaterThan(0);
    for (const href of oldHrefs) expect(newHrefs.filter((h) => h === href)).toHaveLength(1);
  });

  it("lists every route of the old profile settings menu exactly once", () => {
    const oldHrefs = Object.values(GROUPED_PROFILE_SETTINGS)
      .flat()
      .map((item) => `/settings/profile/${item.key}/`);
    for (const href of oldHrefs) expect(newHrefs.filter((h) => h === href)).toHaveLength(1);
  });

  it("has no duplicate routes", () => {
    expect(new Set(newHrefs).size).toBe(newHrefs.length);
  });

  it("keeps admin-only workspace items admin-only", () => {
    const items = SETTINGS_NAV_GROUPS.flatMap((group) => group.items);
    for (const item of items) {
      if (item.scope !== "workspace") continue;
      const original = Object.values(WORKSPACE_SETTINGS).find((setting) => setting.href === item.href);
      expect(item.access).toEqual(original?.access);
    }
  });

  it("builds project links under the chosen project", () => {
    expect(newHrefs).toContain("/acme/settings/projects/p1/states/");
  });
});
