/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { expect, it, vi } from "vitest";
import { ProjectService } from "@/services/project";
import type { TProject } from "@incursion/types";
import { ProjectStore } from "./project.store";

const project = (fields: Partial<TProject>) => ({ id: "p1", name: "Old", ...fields }) as TProject;

it("keeps an edit on screen while a reload brings the older values, and undoes it when the save fails", async () => {
  const store = new ProjectStore({} as ConstructorParameters<typeof ProjectStore>[0]);
  store.projectMap = { p1: project({ guest_view_all_features: false }) };
  let refuse = (_error: Error) => {};
  vi.spyOn(ProjectService.prototype, "updateProject").mockReturnValue(
    new Promise((_resolve, reject) => {
      refuse = reject;
    })
  );
  vi.spyOn(ProjectService.prototype, "getProject").mockResolvedValue(
    project({ name: "Renamed by someone else", guest_view_all_features: false })
  );

  const saving = store.updateProject("demo", "p1", { guest_view_all_features: true });
  await store.fetchProjectDetails("demo", "p1");
  expect(store.projectMap.p1).toMatchObject({ name: "Renamed by someone else", guest_view_all_features: true });

  refuse(new Error("refused"));
  await expect(saving).rejects.toThrow("refused");
  await store.fetchProjectDetails("demo", "p1");
  expect(store.projectMap.p1.guest_view_all_features).toBe(false);
});
