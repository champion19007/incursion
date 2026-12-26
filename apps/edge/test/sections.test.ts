// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Project sections: a flat grouping tier in a project. Work items hold a nullable section_id
// (null = the "Unsectioned" group), validated to the project and nulled, not cascaded, on section delete.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

describe("project sections", () => {
  it("creates a section and auto-assigns sort_order", async () => {
    const p = await setupProject();
    const id = uuid();
    expectCommitted(await p.run(p.member, op("section", "create", id, { project_id: p.projectId, name: "Triage" })));
    const [row] = await p.sql("SELECT project_id, name, sort_order FROM sections WHERE id = ?", id);
    expect(row).toMatchObject({ project_id: p.projectId, name: "Triage" });
    expect(typeof row!.sort_order).toBe("number");
  });

  it("gives successive sections increasing sort_order", async () => {
    const p = await setupProject();
    const a = uuid();
    const b = uuid();
    expectCommitted(await p.run(p.member, op("section", "create", a, { project_id: p.projectId, name: "A" })));
    expectCommitted(await p.run(p.member, op("section", "create", b, { project_id: p.projectId, name: "B" })));
    const [ra] = await p.sql("SELECT sort_order FROM sections WHERE id = ?", a);
    const [rb] = await p.sql("SELECT sort_order FROM sections WHERE id = ?", b);
    expect(Number(rb!.sort_order)).toBeGreaterThan(Number(ra!.sort_order));
  });

  it("puts a work item into a section", async () => {
    const p = await setupProject();
    const sectionId = uuid();
    expectCommitted(
      await p.run(p.member, op("section", "create", sectionId, { project_id: p.projectId, name: "Backlog" }))
    );
    const { itemId, result } = await p.createItem(p.member, { section_id: sectionId });
    expectCommitted(result);
    const [row] = await p.sql("SELECT section_id FROM work_items WHERE id = ?", itemId);
    expect(row!.section_id).toBe(sectionId);
  });

  it("rejects a section_id that is not a section of this project", async () => {
    const p = await setupProject();
    const { result } = await p.createItem(p.member, { section_id: uuid() });
    expectRejected(result, 400, "invalid_field");
  });

  it("sends a project's sections to its members when they load the workspace", async () => {
    const p = await setupProject();
    const id = uuid();
    expectCommitted(await p.run(p.member, op("section", "create", id, { project_id: p.projectId, name: "Triage" })));
    const seenBy = async (user: typeof p.member) => {
      const snapshot = await p.snapshot(user);
      return snapshot.ok ? snapshot.value.entities.section : undefined;
    };
    expect(await seenBy(p.member2)).toEqual([expect.objectContaining({ id, name: "Triage" })]);
    expect(await seenBy(p.outsider)).toEqual([]);
  });

  it("does not let a guest manage sections", async () => {
    const p = await setupProject();
    const result = await p.run(p.guest, op("section", "create", uuid(), { project_id: p.projectId, name: "Nope" }));
    expect(result).toMatchObject({ kind: "rejected", status: 403 });
  });

  it("frees work items when their section is deleted (no cascade delete)", async () => {
    const p = await setupProject();
    const sectionId = uuid();
    expectCommitted(
      await p.run(p.member, op("section", "create", sectionId, { project_id: p.projectId, name: "Temp" }))
    );
    const { itemId, result } = await p.createItem(p.member, { section_id: sectionId });
    expectCommitted(result);
    expectCommitted(await p.run(p.member, op("section", "delete", sectionId)));
    const [row] = await p.sql("SELECT section_id FROM work_items WHERE id = ?", itemId);
    expect(row).toBeDefined();
    expect(row!.section_id).toBeNull();
  });
});
