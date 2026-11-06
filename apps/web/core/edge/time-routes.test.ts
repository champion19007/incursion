/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";
import { localToday, mondayOf } from "./time-routes";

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

describe("time tracking on edge", () => {
  it("finds the week and today's date in the person's time zone", () => {
    expect(mondayOf("2026-11-06")).toBe("2026-11-02");
    expect(mondayOf("2026-11-02")).toBe("2026-11-02");
    expect(mondayOf("2026-11-08")).toBe("2026-11-02");
    const lateUtc = new Date("2026-11-06T23:30:00Z");
    expect(localToday("UTC", lateUtc)).toBe("2026-11-06");
    expect(localToday("Pacific/Auckland", lateUtc)).toBe("2026-11-07");
  });

  it("logs, edits and deletes time and shows the weekly totals", async () => {
    const { context, base, itemId } = await setup();
    const today = localToday(undefined);
    const logged = await call(context, "POST", `${base}/time-entries/`, {
      issue_id: itemId,
      spent_on: today,
      duration_minutes: 90,
      note: "Draft",
    });
    expect(logged.status).toBe(201);
    expect(logged.data).toMatchObject({
      issue_id: itemId,
      issue_name: "Write the plan",
      sequence_id: 1,
      project_identifier: "LCH",
      user_id: "user-alice",
      user_name: "Alice",
      duration_minutes: 90,
      note: "Draft",
    });
    const entryId = String(logged.data.id);

    const edited = await call(context, "PATCH", `${base}/time-entries/${entryId}/`, {
      issue_id: itemId,
      spent_on: today,
      duration_minutes: 120,
      note: "Draft and review",
    });
    expect(edited.data).toMatchObject({ duration_minutes: 120, note: "Draft and review" });

    const sheet = await call(context, "GET", `${base}/time-entries/?week_start=${today}&scope=project`);
    expect(sheet.data).toMatchObject({
      total_minutes: 120,
      daily_totals: { [today]: 120 },
      week_start: mondayOf(today),
      scope: "project",
      can_view_project: true,
    });
    const forItem = await call(context, "GET", `${base}/time-entries/?issue_id=${itemId}`);
    expect((forItem.data.results as unknown[]).length).toBe(1);

    expect((await call(context, "DELETE", `${base}/time-entries/${entryId}/`)).status).toBe(204);
    expect((await call(context, "GET", `${base}/time-entries/?issue_id=${itemId}`)).data.total_minutes).toBe(0);
  });

  it("gives Django's messages for a future date, a bad duration and another project's item", async () => {
    const { context, base, itemId } = await setup();
    const future = await call(context, "POST", `${base}/time-entries/`, {
      issue_id: itemId,
      spent_on: "2999-01-01",
      duration_minutes: 0,
    });
    expect(future.status).toBe(400);
    expect(future.data).toEqual({
      spent_on: ["Time cannot be logged for a future date."],
      duration_minutes: ["Enter whole minutes from 1 to 1440."],
    });
    const elsewhere = await call(context, "POST", `${base}/time-entries/`, {
      issue_id: "not-an-item-here",
      spent_on: "2026-01-05",
      duration_minutes: 10,
    });
    expect(elsewhere.data).toEqual({ issue_id: ["Choose a work item in this project."] });
  });

  it("shows the server's refusal in Django's words", async () => {
    const { context, server, base, itemId } = await setup();
    const logged = await call(context, "POST", `${base}/time-entries/`, {
      issue_id: itemId,
      spent_on: "2026-01-05",
      duration_minutes: 10,
    });
    server.refuseNext = { status: 403, code: "own_entries_only" };
    const refused = await call(context, "DELETE", `${base}/time-entries/${String(logged.data.id)}/`);
    expect(refused).toEqual({ status: 403, data: { detail: "You can only change your own time entries." } });
  });
});
