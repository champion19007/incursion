/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { progressPercent } from "./goal-routes";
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
  const item = await call(edge.context, "POST", `${base}/issues/`, { name: "Write the plan" });
  return { ...edge, base, itemId: String(item.data.id) };
};

describe("goals and ideas on edge", () => {
  it("creates, lists, searches and edits goals with their work items", async () => {
    const { context, base, itemId } = await setup();
    const goal = await call(context, "POST", `${base}/goals/`, {
      title: "Grow signups",
      description: "Double them",
      status: "active",
      target_date: "2026-12-31",
      issue_ids: [itemId],
    });
    expect(goal.status).toBe(201);
    expect(goal.data).toMatchObject({
      title: "Grow signups",
      status: "active",
      target_date: "2026-12-31",
      work_items: [{ id: itemId, name: "Write the plan", identifier: "LCH-1", completed: false }],
      can_edit: true,
      created_by_id: "user-alice",
    });
    await call(context, "POST", `${base}/goals/`, { title: "Cut costs", description: "", status: "planned" });

    const listed = await call(context, "GET", `${base}/goals/?search=grow`);
    expect(listed.data).toMatchObject({ count: 1, next_page: null });
    const paged = await call(context, "GET", `${base}/goals/?page=1&page_size=1`);
    expect(paged.data).toMatchObject({ count: 2, next_page: 2 });

    const goalId = String(goal.data.id);
    const edited = await call(context, "PATCH", `${base}/goals/${goalId}/`, { status: "achieved", issue_ids: [] });
    expect(edited.data).toMatchObject({ status: "achieved", work_items: [] });
    expect((await call(context, "DELETE", `${base}/goals/${goalId}/`)).status).toBe(204);
    expect((await call(context, "GET", `${base}/goals/`)).data.count).toBe(1);
  });

  it("turns an idea into a work item with its title and escaped description", async () => {
    const { context, base } = await setup();
    const idea = await call(context, "POST", `${base}/ideas/`, {
      title: "Referral scheme",
      description: "Pay <b>£5</b>\nper friend",
      status: "inbox",
      goal_id: null,
    });
    expect(idea.data).toMatchObject({ title: "Referral scheme", status: "inbox", goal_id: null, work_item: null });
    const converted = await call(context, "POST", `${base}/ideas/${String(idea.data.id)}/convert/`, {});
    expect(converted.data).toMatchObject({
      status: "accepted",
      work_item: { name: "Referral scheme", identifier: "LCH-2" },
    });
    const itemId = (converted.data.work_item as { id: string }).id;
    const item = await call(context, "GET", `${base}/issues/${itemId}/`);
    expect(item.data.description_html).toBe("<p>Pay &lt;b&gt;£5&lt;/b&gt;<br>per friend</p>");
    // Converting again changes nothing.
    const again = await call(context, "POST", `${base}/ideas/${String(idea.data.id)}/convert/`, {});
    expect((again.data.work_item as { id: string }).id).toBe(itemId);
  });

  it("finds work items to link by name or number", async () => {
    const { context, base } = await setup();
    await call(context, "POST", `${base}/issues/`, { name: "Book the venue" });
    const byName = await call(context, "GET", `${base}/planning/work-items/?search=venue`);
    expect(byName.data).toEqual({
      results: [expect.objectContaining({ name: "Book the venue", identifier: "LCH-2" })],
      count: 1,
    });
    const byNumber = await call(context, "GET", `${base}/planning/work-items/?search=1`);
    expect((byNumber.data.results as { identifier: string }[]).map((i) => i.identifier)).toEqual(["LCH-1"]);
  });

  it("shows the server's refusals in Django's words", async () => {
    const { context, server, base } = await setup();
    server.refuseNext = { status: 400, code: "invalid_field", field: "title" };
    const refused = await call(context, "POST", `${base}/goals/`, { title: "x" });
    expect(refused).toEqual({ status: 400, data: { title: ["Enter a title of up to 255 characters."] } });
  });
});

describe("key results on edge", () => {
  it("adds, edits and removes key results with their progress", async () => {
    const { context, base } = await setup();
    const goal = await call(context, "POST", `${base}/goals/`, { title: "Grow" });
    const metrics = `${base}/goals/${String(goal.data.id)}/metrics`;
    const created = await call(context, "POST", `${metrics}/`, {
      name: "Signups",
      unit: "people",
      start_value: "100.0000",
      target_value: "200.0000",
      current_value: "150.0000",
    });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: "Signups", unit: "people", progress_percent: 50 });
    const metricId = String(created.data.id);
    const edited = await call(context, "PATCH", `${metrics}/${metricId}/`, { current_value: "250.0000" });
    expect(edited.data.progress_percent).toBe(100);
    expect((await call(context, "GET", `${metrics}/`)).data).toEqual([expect.objectContaining({ id: metricId })]);
    expect((await call(context, "DELETE", `${metrics}/${metricId}/`)).status).toBe(204);
    expect((await call(context, "GET", `${metrics}/`)).data).toEqual([]);
  });

  it("works out progress like Django, including targets below the start", () => {
    expect(progressPercent("0.0000", "3.0000", "1.0000")).toBe(33.33);
    expect(progressPercent("10.0000", "0.0000", "2.5000")).toBe(75);
    expect(progressPercent("0.0000", "10.0000", "-5.0000")).toBe(0);
  });
});
