/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { toMatchQuery } from "./search-index";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & unknown[] };
};

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
  const item = async (name: string, extra: Record<string, unknown> = {}) =>
    String((await call(edge.context, "POST", `${base}/issues/`, { name, ...extra })).data.id);
  return { ...edge, base, item, projectId: String(project.data.id) };
};

type TResults = { results: Record<string, { name: string }[]> };

describe("search on the local copy", () => {
  it("turns what the user typed into a safe prefix query", () => {
    expect(toMatchQuery("lau pl")).toBe('"lau"* "pl"*');
    expect(toMatchQuery('NEAR(a b) OR "x')).toBe('"NEAR"* "a"* "b"* "OR"* "x"*');
    expect(toMatchQuery("  ...  ")).toBeNull();
  });

  it("finds work items by words in the title or description, accents ignored, titles first", async () => {
    const { context, item } = await setup();
    await item("Write the café menu");
    await item("Pick a venue", { description_html: "<p>Near the <b>cafe</b> on the corner</p>" });
    await item("Unrelated");
    const found = await call(context, "GET", "/api/workspaces/acme/search/?search=cafe&workspace_search=true");
    expect((found.data as unknown as TResults).results.issue.map((i) => i.name)).toEqual([
      "Write the café menu",
      "Pick a venue",
    ]);
  });

  it("finds a work item by its identifier, and projects, cycles and views by name", async () => {
    const { context, base, item } = await setup();
    await item("First");
    await item("Second");
    await call(context, "POST", `${base}/cycles/`, { name: "Launch week" });
    await call(context, "POST", `${base}/views/`, { name: "Launch blockers" });
    const byKey = (await call(context, "GET", "/api/workspaces/acme/search/?search=LCH-2")).data as unknown as TResults;
    expect(byKey.results.issue.map((i) => i.name)).toEqual(["Second"]);
    const byName = (await call(context, "GET", "/api/workspaces/acme/search/?search=launch"))
      .data as unknown as TResults;
    expect(byName.results.project.map((p) => p.name)).toEqual(["Launch"]);
    expect(byName.results.cycle.map((c) => c.name)).toEqual(["Launch week"]);
    expect(byName.results.issue_view.map((v) => v.name)).toEqual(["Launch blockers"]);
  });

  it("finds docs by their title or text, and not archived ones", async () => {
    const { context, copy, base, projectId } = await setup();
    const found = async (words: string) =>
      ((await call(context, "GET", `/api/workspaces/acme/search/?search=${words}`)).data as unknown as TResults).results
        .page;
    const id = String((await call(context, "POST", `${base}/pages/`, { name: "Login retry design" })).data.id);
    // The server sends a doc's text to every copy after it is edited.
    await copy.mutate("page", "update", id, { description_html: "<p>Wait longer each time</p>" });
    expect(await found("login")).toEqual([
      {
        id,
        name: "Login retry design",
        project_ids: [projectId],
        project__identifiers: ["LCH"],
        workspace__slug: "acme",
      },
    ]);
    expect(await found("longer")).toHaveLength(1);
    // A doc without a project is found from inside a project too.
    await call(context, "POST", "/api/workspaces/acme/pages/", { name: "Holiday plan" });
    expect(await found(`holiday&workspace_search=false&project_id=${projectId}`)).toMatchObject([
      { name: "Holiday plan", project_ids: [] },
    ]);
    await call(context, "POST", `${base}/pages/${id}/archive/`);
    expect(await found("login")).toEqual([]);
  });

  it("sees changes made since the last search", async () => {
    const { context, item } = await setup();
    await item("Alpha");
    expect(
      ((await call(context, "GET", "/api/workspaces/acme/search/?search=beta")).data as unknown as TResults).results
        .issue
    ).toEqual([]);
    await item("Beta");
    expect(
      ((await call(context, "GET", "/api/workspaces/acme/search/?search=beta")).data as unknown as TResults).results
        .issue
    ).toHaveLength(1);
  });

  it("offers work items for pickers with Django's exclusions", async () => {
    const { context, base, item } = await setup();
    const parent = await item("Parent task");
    const child = await item("Child task", { parent_id: parent });
    const other = await item("Other task");
    const cycle = String((await call(context, "POST", `${base}/cycles/`, { name: "C" })).data.id);
    await call(context, "POST", `${base}/cycles/${cycle}/cycle-issues/`, { issues: [other] });

    const names = async (query: string) =>
      ((await call(context, "GET", `${base}/search-issues/?${query}`)).data as unknown as { name: string }[])
        .map((i) => i.name)
        // oxlint-disable-next-line unicorn/no-array-sort -- map just made this array
        .sort();
    // Choosing a parent for the child: not itself and not its current parent.
    expect(await names(`search=task&parent=true&issue_id=${child}`)).toEqual(["Other task"]);
    // Adding to a cycle: only work items not already in one.
    expect(await names("search=task&cycle=true")).toEqual(["Child task", "Parent task"]);
    // An empty search lists recent work items.
    expect(await names("search=")).toHaveLength(3);
  });

  it("supports search operators like is:open, assignee:me, priority:high, and due:week", async () => {
    const { context, base, item, me } = await setup();
    const doneState = String(
      (await call(context, "POST", `${base}/states/`, { name: "Done", color: "#16a34a", group: "completed" })).data.id
    );
    const openState = String(
      (
        await call(context, "POST", `${base}/states/`, {
          name: "In Progress",
          color: "#f59e0b",
          group: "started",
        })
      ).data.id
    );

    const today = new Date().toISOString().slice(0, 10);
    const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    await item("Mine due this week", {
      state_id: openState,
      assignee_ids: [me.id],
      priority: "high",
      target_date: inTwoDays,
    });
    await item("Already finished", {
      state_id: doneState,
      assignee_ids: [me.id],
      priority: "high",
      target_date: today,
    });
    await item("Overdue bug", {
      state_id: openState,
      priority: "urgent",
      target_date: yesterday,
    });

    const findIssues = async (q: string) =>
      (
        (await call(context, "GET", `/api/workspaces/acme/search/?search=${encodeURIComponent(q)}`))
          .data as unknown as TResults
      ).results.issue.map((i) => i.name);

    expect(await findIssues("is:open assignee:me due:week")).toEqual(["Mine due this week"]);
    expect(await findIssues("is:closed")).toEqual(["Already finished"]);
    expect(await findIssues("due:overdue priority:urgent")).toEqual(["Overdue bug"]);
    expect(await findIssues("-is:closed Mine")).toEqual(["Mine due this week"]);
  });
});

describe("mention suggestions on edge", () => {
  it("suggests workspace members whose name matches", async () => {
    const { context, members } = await createTestEdge();
    members.push({ userId: "user-bob", displayName: "Bob", role: 15 });
    const found = await call(
      context,
      "GET",
      "/api/workspaces/acme/entity-search/?query_type=user_mention&query=bo&count=5"
    );
    expect(found.data).toEqual({
      user_mention: [{ member__id: "user-bob", member__display_name: "Bob", member__avatar_url: "" }],
    });
  });
});
