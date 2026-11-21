/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & unknown[] };
};

type TItem = { id: string; name: string; kind: string; [key: string]: unknown };
const results = (data: unknown) => (data as { results: TItem[] }).results;

const project = async (context: TEdgeContext, name: string, identifier: string) => {
  const created = await call(context, "POST", "/api/workspaces/acme/projects/", { name, identifier });
  return `/api/workspaces/acme/projects/${String(created.data.id)}`;
};

const TAIGA = {
  slug: "launch",
  name: "Launch",
  us_statuses: [
    { name: "New", is_closed: false },
    { name: "Done", is_closed: true, color: "#00aa00" },
  ],
  task_statuses: [{ name: "In progress", is_closed: false }],
  priorities: [
    { name: "Low", order: 1 },
    { name: "Normal", order: 2 },
    { name: "High", order: 3 },
  ],
  roles: [
    { name: "Back", computable: true },
    { name: "Stakeholder", computable: false },
  ],
  milestones: [{ name: "Sprint 1", estimated_start: "2026-01-05", estimated_finish: "2026-01-19" }],
  user_stories: [
    {
      ref: 1,
      subject: "Sign in <fast>",
      description: "Line one\nLine two",
      status: "Done",
      priority: "High",
      milestone: "Sprint 1",
      tags: [["auth", "#ff0000"], "web"],
      role_points: [
        { role: "Back", points: 3 },
        { role: "Stakeholder", points: 8 },
      ],
      history: [{ comment: "Shipped", user: "Dana" }, { comment: "" }],
    },
  ],
  tasks: [{ ref: 2, subject: "Write the form", status: "In progress", user_story: 1 }],
  wiki_pages: [{ slug: "home", content: "# Welcome" }],
};

describe("planning packs on edge", () => {
  it("exports a project's planning data and imports it into another project once", async () => {
    const { context } = await createTestEdge();
    const source = await project(context, "Launch", "LCH");
    const created = await call(context, "POST", `${source}/agile/backlog/`, {
      names: ["Book the venue", "Print badges"],
      kind: "story",
    });
    const [venue] = created.data as unknown as TItem[];
    await call(context, "POST", `${source}/agile/backlog/`, {
      names: ["Call caterer"],
      kind: "task",
      parent_id: venue!.id,
    });

    const exported = await call(context, "GET", `${source}/agile/portability/`);
    const pack = JSON.parse(await (exported.data as unknown as Blob).text()) as Record<string, unknown>;
    expect(pack).toMatchObject({ format: "qwertyqas-planning-v1", pages: [] });
    const items = pack.items as Record<string, unknown>[];
    expect(items.map((item) => [item.name, item.kind])).toEqual([
      ["Book the venue", "story"],
      ["Print badges", "story"],
      ["Call caterer", "task"],
    ]);
    expect(items[2]!.parent_key).toBe(venue!.id);

    const template = await call(context, "GET", `${source}/agile/portability/?template=true`);
    const empty = JSON.parse(await (template.data as unknown as Blob).text()) as Record<string, unknown[]>;
    expect([empty.items!.length, empty.states!.length > 0]).toEqual([0, true]);

    const target = await project(context, "Copy", "CPY");
    const preview = await call(context, "POST", `${target}/agile/portability/`, { archive: pack, apply: "false" });
    expect(preview.data).toMatchObject({ preview: true, items: 3, sprints: 0, pages: 0 });
    expect(results((await call(context, "GET", `${target}/agile/backlog/`)).data)).toEqual([]);

    const imported = await call(context, "POST", `${target}/agile/portability/`, { archive: pack, apply: "true" });
    expect(imported.data).toMatchObject({ imported: true, items: 3 });
    const backlog = results((await call(context, "GET", `${target}/agile/backlog/`)).data);
    expect(new Set(backlog.map((item) => `${item.name}: ${item.kind}`))).toEqual(
      new Set(["Book the venue: story", "Print badges: story", "Call caterer: task"])
    );
    const task = backlog.find((item) => item.name === "Call caterer")!;
    expect(task.parent_id).toBe(backlog.find((item) => item.name === "Book the venue")!.id);

    const again = await call(context, "POST", `${target}/agile/portability/`, { archive: pack, apply: "true" });
    expect(again).toEqual({
      status: 400,
      data: { detail: "This archive has already been imported into the project." },
    });
  });

  it("imports a Taiga project export: statuses, priorities, sprints, tasks and comments", async () => {
    const { context } = await createTestEdge();
    const target = await project(context, "From Taiga", "TGA");
    const preview = await call(context, "POST", `${target}/agile/portability/`, { archive: TAIGA, apply: "false" });
    expect(preview.data).toMatchObject({ preview: true, items: 2, sprints: 1, states: 3, pages: 0 });
    expect((preview.data.warnings as string[]).some((warning) => warning.includes("1 wiki pages were skipped"))).toBe(
      true
    );

    const imported = await call(context, "POST", `${target}/agile/portability/`, { archive: TAIGA, apply: "true" });
    expect(imported.data).toMatchObject({ imported: true, items: 2 });

    const backlog = results((await call(context, "GET", `${target}/agile/backlog/`)).data);
    const story = backlog.find((item) => item.kind === "story")!;
    const task = backlog.find((item) => item.kind === "task")!;
    // "High" is a named priority whose level becomes the work item's own priority.
    expect(story).toMatchObject({ name: "Sign in <fast>", state_name: "Story · Done", priority: "high" });
    expect(task).toMatchObject({ name: "Write the form", state_name: "Task · In progress", parent_id: story.id });
    // Only computable roles carry estimates.
    expect(Object.values(story.role_points as Record<string, string>)).toEqual(["3"]);

    const states = (await call(context, "GET", `${target}/states/`)).data as unknown as {
      name: string;
      group: string;
    }[];
    expect(states.find((state) => state.name === "Story · Done")!.group).toBe("completed");
    const cycles = (await call(context, "GET", `${target}/agile/cycles/`)).data as unknown as { results: TItem[] };
    expect(cycles.results.map((cycle) => [cycle.name, cycle.total])).toEqual([["Sprint 1", 1]]);
    const config = (await call(context, "GET", `${target}/agile/configuration/`)).data;
    expect((config.priorities as { name: string; level: string }[]).map((p) => [p.name, p.level])).toEqual([
      ["Low", "low"],
      ["Normal", "medium"],
      ["High", "high"],
    ]);
  });

  it("refuses archives it cannot read", async () => {
    const { context } = await createTestEdge();
    const target = await project(context, "Empty", "EMP");
    const post = (archive: unknown) =>
      call(context, "POST", `${target}/agile/portability/`, { archive, apply: "false" });
    expect((await post({ format: "something-else" })).data.detail).toMatch(/^Unsupported archive format/);
    expect((await post("not an object")).data.detail).toBe("Choose a JSON project archive.");
    const base = { format: "qwertyqas-planning-v1", states: [{ key: "s", name: "Todo", group: "unstarted" }] };
    expect(
      (await post({ ...base, items: [{ key: "a", name: "A", kind: "story", state_key: "missing" }] })).data.detail
    ).toBe("An item references a missing state or sprint.");
    expect(
      (
        await post({
          ...base,
          items: [
            { key: "a", name: "A", kind: "story" },
            { key: "b", name: "B", kind: "story", parent_key: "a" },
          ],
        })
      ).data.detail
    ).toBe("Tasks must reference a top-level story, issue or epic.");
    expect(
      (
        await post({
          ...base,
          items: [
            { key: "a", name: "A", kind: "story" },
            { key: "a", name: "B", kind: "story" },
          ],
        })
      ).data.detail
    ).toBe("Duplicate items identifiers.");
  });
});
