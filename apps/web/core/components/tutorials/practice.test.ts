// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it, vi } from "vitest";
import { createPracticeProject, GET_STARTED, PRACTICE_NAME, PRACTICE_WORK_ITEMS } from "./practice";

const deps = (projects: { id: string; name: string; identifier: string }[] = []) => ({
  projects,
  createProject: vi.fn(async () => ({ id: "new" })),
  createWorkItem: vi.fn(async (_projectId: string, data: { name: string }) => ({ id: `id-${data.name}` })),
  createCycle: vi.fn(async () => ({})),
  createModule: vi.fn(async () => ({})),
  now: () => Date.parse("2026-11-29T10:00:00Z"),
});

describe("practice project", () => {
  it("creates the project with its sample work, a two-week cycle and a module", async () => {
    const d = deps();
    expect(await createPracticeProject(d)).toBe("new");
    expect(d.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ name: PRACTICE_NAME, identifier: "PRACTICE" })
    );
    // The Get started work item first, then each lesson under it, last lesson first (newest shows first).
    expect(d.createWorkItem).toHaveBeenCalledTimes(PRACTICE_WORK_ITEMS.length + 1);
    expect(d.createWorkItem.mock.calls[0]![1]).toMatchObject({ name: GET_STARTED.name });
    for (const [index, lesson] of PRACTICE_WORK_ITEMS.entries()) {
      expect(d.createWorkItem.mock.calls[PRACTICE_WORK_ITEMS.length - index]![1]).toMatchObject({
        name: lesson.name,
        parent_id: `id-${GET_STARTED.name}`,
      });
    }
    expect(d.createCycle).toHaveBeenCalledWith("new", {
      name: "Practice cycle",
      start_date: "2026-11-29",
      end_date: "2026-12-12",
    });
    expect(d.createModule).toHaveBeenCalledOnce();
  });

  it("reuses an existing practice project, and avoids a taken identifier", async () => {
    const reuse = deps([{ id: "p9", name: PRACTICE_NAME, identifier: "PRACTICE" }]);
    expect(await createPracticeProject(reuse)).toBe("p9");
    expect(reuse.createProject).not.toHaveBeenCalled();

    const clash = deps([{ id: "p1", name: "Practice room booking", identifier: "PRACTICE" }]);
    await createPracticeProject(clash);
    expect(clash.createProject).toHaveBeenCalledWith(expect.objectContaining({ identifier: "PRACTICE2" }));
  });
});
