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

const N = "/api/workspaces/acme/users/notifications";

/** A project, two work items (one assigned to Alice) and notifications for Alice, as the server sends them. */
const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
  const assigned = String(
    (await call(edge.context, "POST", `${base}/issues/`, { name: "Mine", assignee_ids: ["user-alice"] })).data.id
  );
  await edge.client.query("UPDATE s_work_items SET created_by = 'user-bob'");
  await edge.client.query("UPDATE work_items SET created_by = 'user-bob'");
  const other = String((await call(edge.context, "POST", `${base}/issues/`, { name: "Theirs" })).data.id);
  await edge.client.query("UPDATE s_work_items SET created_by = 'user-bob' WHERE id = ?", other);
  await edge.client.query("UPDATE work_items SET created_by = 'user-bob' WHERE id = ?", other);
  let n = 0;
  const add = async (itemId: string, field: string, newValue: string) => {
    for (const table of ["s_notifications", "notifications"]) {
      // oxlint-disable-next-line no-await-in-loop -- both copies of the row
      await edge.client.query(
        `INSERT INTO ${table} (id, project_id, receiver_id, work_item_id, field, verb, actor_id, new_value, created_by, created_at, updated_at)
         VALUES (?, ?, 'user-alice', ?, ?, 'updated', 'user-bob', ?, 'user-bob', ?, ?)`,
        `note-${n}`,
        String(project.data.id),
        itemId,
        field,
        newValue,
        1_700_000_000 + n,
        1_700_000_000 + n
      );
    }
    n += 1;
    return `note-${n - 1}`;
  };
  const first = await add(assigned, "assignees", "Alice");
  const second = await add(other, "state", "Done");
  return { ...edge, first, second };
};

describe("inbox on edge", () => {
  it("lists my notifications newest first, with the work item and the change", async () => {
    const { context } = await setup();
    const list = await call(context, "GET", `${N}/?archived=false`);
    const results = list.data.results as unknown as {
      title: string;
      data: {
        issue: { identifier: string; sequence_id: number };
        issue_activity: { field: string; new_value: string };
      };
    }[];
    expect(results.map((r) => [r.title, r.data.issue_activity.field, r.data.issue_activity.new_value])).toEqual([
      ["Theirs", "state", "Done"],
      ["Mine", "assignees", "Alice"],
    ]);
    expect(results[1]!.data.issue).toMatchObject({ identifier: "LCH", sequence_id: 1 });
    expect((await call(context, "GET", `${N}/unread/`)).data).toEqual({
      total_unread_notifications_count: 2,
      mention_unread_notifications_count: 0,
    });
  });

  it("filters by type like Django: assigned, created, subscribed", async () => {
    const { context } = await setup();
    const titles = async (type: string) =>
      ((await call(context, "GET", `${N}/?type=${type}`)).data.results as unknown as { title: string }[]).map(
        (r) => r.title
      );
    expect(await titles("assigned")).toEqual(["Mine"]);
    expect(await titles("subscribed")).toEqual(["Theirs"]);
    expect(await titles("created")).toEqual([]);
  });

  it("marks read, unread, archived and all read", async () => {
    const { context, first } = await setup();
    await call(context, "POST", `${N}/${first}/read/`);
    expect((await call(context, "GET", `${N}/unread/`)).data.total_unread_notifications_count).toBe(1);
    expect(((await call(context, "GET", `${N}/?read=false`)).data.results as unknown[]).length).toBe(1);
    await call(context, "DELETE", `${N}/${first}/read/`);
    await call(context, "POST", `${N}/${first}/archive/`);
    expect(((await call(context, "GET", `${N}/?archived=true`)).data.results as unknown[]).length).toBe(1);
    await call(context, "POST", `${N}/mark-all-read/`, { archived: false });
    expect((await call(context, "GET", `${N}/unread/`)).data.total_unread_notifications_count).toBe(0);
  });

  it("snoozes a notification out of the count until its time, and unsnoozes it", async () => {
    const { context, first } = await setup();
    const unread = async () => (await call(context, "GET", `${N}/unread/`)).data.total_unread_notifications_count;
    expect(await unread()).toBe(2);
    const later = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const snoozed = await call(context, "PATCH", `${N}/${first}/`, { snoozed_till: later });
    expect(typeof snoozed.data.snoozed_till).toBe("string");
    expect(await unread()).toBe(1);
    // A snooze that has passed counts as none.
    await call(context, "PATCH", `${N}/${first}/`, { snoozed_till: new Date(Date.now() - 1000).toISOString() });
    expect(await unread()).toBe(2);
    await call(context, "PATCH", `${N}/${first}/`, { snoozed_till: later });
    expect((await call(context, "PATCH", `${N}/${first}/`, {})).data.snoozed_till).toBeUndefined();
    expect(await unread()).toBe(2);
    expect((await call(context, "PATCH", `${N}/${first}/`, { snoozed_till: "soon" })).status).toBe(400);
  });
});
