/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { handleEdgeRequest } from "./adapter";
import { csvPack, fetchGithubIssues, githubPack, groupOf, parseCsv, trelloPack } from "./importers";
import { createTestEdge } from "./test-utils";

describe("reading other tools' exports", () => {
  it("parses CSV with quotes, commas and line breaks inside fields", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
    ]);
  });

  it("names a column's group the way most tools name them", () => {
    expect(["Backlog", "To Do", "In Progress", "Code review", "Done", "Won't do"].map(groupOf)).toEqual([
      "backlog",
      "unstarted",
      "started",
      "started",
      "completed",
      "cancelled",
    ]);
  });

  it("turns a Jira CSV into work items with sub-tasks, sprints, labels and priorities", () => {
    const csv = [
      "Summary,Issue key,Issue id,Parent id,Issue Type,Status,Priority,Labels,Labels,Sprint,Description,Due date",
      'Checkout fails,SHOP-1,100,,Bug,In Progress,Highest,payments,web,Sprint 4,"Steps <b>1</b>",2026-12-01',
      "Write the fix,SHOP-2,101,100,Sub-task,To Do,Medium,,,Sprint 4,,",
    ].join("\n");
    const pack = csvPack(csv)!;
    expect(pack.source).toBe("jira");
    expect(pack.items).toMatchObject([
      {
        key: "jira:SHOP-1",
        kind: "issue",
        priority: "urgent",
        tags: ["payments", "web"],
        cycle_key: "sprint:Sprint 4",
        target_date: "2026-12-01",
        description_html: "<p>Steps &lt;b&gt;1&lt;/b&gt;</p>",
      },
      { key: "jira:SHOP-2", kind: "task", parent_key: "jira:SHOP-1" },
    ]);
    expect(pack.states.map((state) => [state.name, state.group])).toEqual([
      ["In Progress", "started"],
      ["To Do", "unstarted"],
    ]);
  });

  it("reads Asana and Pivotal CSVs by their headers, and nothing else", () => {
    const asana = csvPack(
      'Task ID,Name,Section/Column,Completed At,Assignee Email,Due Date,Tags,Notes,Parent task\n1,Launch,Doing,,ann@example.com,2026-12-02,"a, b",,\n2,Done one,Doing,2026-11-01,,,,,'
    )!;
    expect(asana.items.map((item) => [item.name, item.state_key, item.assignees])).toEqual([
      ["Launch", "state:Doing", ["ann@example.com"]],
      ["Done one", "state:Done", []],
    ]);
    const pivotal = csvPack(
      "Id,Title,Type,Current State,Iteration,Iteration Start,Iteration End\n7,Login,bug,accepted,3,2026-11-01,2026-11-14"
    )!;
    expect(pivotal.items[0]).toMatchObject({ kind: "issue", cycle_key: "iteration:3" });
    expect(pivotal.states[0]).toMatchObject({ group: "completed" });
    expect(csvPack("name,email\nann,ann@example.com")).toBeUndefined();
  });

  it("turns a Trello board into cards per list, with comments, leaving archived ones out", () => {
    const pack = trelloPack({
      name: "Roadmap",
      lists: [
        { id: "l1", name: "Doing" },
        { id: "l2", name: "Done" },
        { id: "l3", name: "Old", closed: true },
      ],
      cards: [
        {
          id: "c1",
          name: "Ship it",
          idList: "l1",
          desc: "Soon",
          labels: [{ name: "launch" }],
          due: "2026-12-03T10:00:00Z",
        },
        { id: "c2", name: "Archived", idList: "l2", closed: true },
        { id: "c3", name: "In an old list", idList: "l3" },
      ],
      actions: [
        { type: "commentCard", data: { card: { id: "c1" }, text: "Nearly" }, memberCreator: { fullName: "Bo" } },
      ],
    });
    expect(pack.items).toMatchObject([
      {
        name: "Ship it",
        state_key: "state:Doing",
        tags: ["launch"],
        target_date: "2026-12-03",
        comments: [{ author: "Bo" }],
      },
    ]);
  });

  it("reads GitHub issues with the pasted token, leaving pull requests out", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            { number: 1, title: "Crash", state: "open", labels: [{ name: "bug" }] },
            { number: 2, title: "A PR", state: "closed", pull_request: {} },
          ])
        )
    );
    const issues = await fetchGithubIssues("acme/shop", "token-1", fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith(
      "https://api.github.com/repos/acme/shop/issues?state=all&per_page=100&page=1",
      expect.objectContaining({ headers: expect.objectContaining({ authorization: "Bearer token-1" }) })
    );
    expect(githubPack("acme/shop", issues).items).toMatchObject([
      { name: "Crash", kind: "issue", state_key: "state:Open" },
    ]);
    await expect(fetchGithubIssues("not a repo", "t", fetcher as unknown as typeof fetch)).rejects.toThrow(
      "owner/name"
    );
  });

  it("previews and imports a CSV file through Agile settings > Import", async () => {
    const { context } = await createTestEdge();
    const [, project] = await handleEdgeRequest(
      { method: "POST", path: "/api/workspaces/acme/projects", params: {}, body: { name: "Shop", identifier: "SHP" } },
      context
    );
    const path = `/api/workspaces/acme/projects/${String((project as { id: string }).id)}/agile/portability`;
    const upload = (apply: boolean) => {
      const form = new FormData();
      form.set("file", new Blob(["Summary,Issue key,Issue Type,Status\nFirst,SHOP-1,Story,To Do\n"]));
      form.set("apply", String(apply));
      return handleEdgeRequest({ method: "POST", path, params: {}, body: form }, context);
    };
    const [, preview] = await upload(false);
    expect(preview).toMatchObject({ preview: true, items: 1, states: 1 });
    const [status] = await upload(true);
    expect(status).toBe(201);
  });
});
