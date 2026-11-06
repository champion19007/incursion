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
  return { status, data: data as Record<string, unknown> };
};

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
  return { ...edge, base };
};

describe("boards on edge", () => {
  it("lists the templates with the task board first", async () => {
    const { context, base } = await setup();
    const templates = (await call(context, "GET", `${base}/board-templates/`)).data as unknown as { id: string }[];
    expect(templates[0]).toMatchObject({ id: "kanban", name: "Task board" });
    expect(templates.map((t) => t.id)).toContain("swot");
  });

  it("creates a board from a template, edits it and archives it", async () => {
    const { context, base } = await setup();
    const board = await call(context, "POST", `${base}/boards/`, {
      name: "Strategy",
      description: "Where we stand",
      template_id: "swot",
    });
    expect(board.status).toBe(201);
    expect(board.data).toMatchObject({
      name: "Strategy",
      template: "swot",
      is_archived: false,
      can_edit: true,
      fields: [expect.objectContaining({ id: "quadrant", type: "select" })],
    });
    const boardId = String(board.data.id);
    const refused = await call(context, "PATCH", `${base}/boards/${boardId}/`, { template_id: "kanban" });
    expect(refused).toEqual({ status: 400, data: { template_id: ["Templates apply when creating a board."] } });
    const archived = await call(context, "PATCH", `${base}/boards/${boardId}/`, { is_archived: true });
    expect(archived.data.is_archived).toBe(true);
    expect((await call(context, "GET", `${base}/boards/`)).data).toMatchObject({ count: 1, next_page: null });
    const noCards = await call(context, "POST", `${base}/boards/${boardId}/cards/`, { title: "Late" });
    expect(noCards).toEqual({ status: 400, data: { detail: "Restore this board before adding cards." } });
  });

  it("adds cards, merges their values, and turns one into a work item", async () => {
    const { context, base } = await setup();
    const board = await call(context, "POST", `${base}/boards/`, {
      name: "Tasks",
      description: "",
      template_id: "kanban",
    });
    const cards = `${base}/boards/${String(board.data.id)}/cards`;
    const card = await call(context, "POST", `${cards}/`, {
      title: "Order badges",
      description: "Two hundred\nwith lanyards",
      properties: { status: "Inbox", priority: "High" },
      issue_id: null,
      is_archived: false,
    });
    expect(card.data).toMatchObject({ title: "Order badges", properties: { status: "Inbox", priority: "High" } });
    const cardId = String(card.data.id);

    const moved = await call(context, "PATCH", `${cards}/${cardId}/`, { properties: { status: "Done" } });
    expect(moved.data.properties).toEqual({ status: "Done", priority: "High" });

    const converted = await call(context, "POST", `${cards}/${cardId}/convert/`, {});
    expect(converted.data).toMatchObject({ work_item: { name: "Order badges", identifier: "LCH-1" } });
    const item = await call(context, "GET", `${base}/issues/${String(converted.data.issue_id)}/`);
    expect(item.data.description_html).toBe("<p>Two hundred<br>with lanyards</p>");

    const listed = await call(context, "GET", `${cards}/?search=badge`);
    expect(listed.data).toMatchObject({ count: 1 });
  });
});
