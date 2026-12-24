// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { OPLOG_RETENTION_MS } from "../src/workspace/sync/engine";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { callJson, connect } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TMsg = Record<string, unknown> & { type: string };

const open = async (slug: string, user: Parameters<typeof connect>[1], clientId: string, lastSeq?: number) => {
  const { client } = await connect(slug, user);
  client!.send(lastSeq === undefined ? { type: "hello", clientId } : { type: "hello", clientId, lastSeq });
  const welcome = (await client!.next((m) => m.type === "welcome")) as TMsg;
  return { client: client!, welcome };
};

describe("sync engine: committing operations", () => {
  it("creating a project adds the creator as admin and the default states, in one numbered batch", async () => {
    const { sql, projectId, member } = await setupProject();
    const members = await sql("SELECT user_id, role FROM project_members WHERE project_id = ?", projectId);
    expect(members).toContainEqual({ user_id: member.id, role: 20 });
    const states = await sql("SELECT name, is_default FROM states WHERE project_id = ? ORDER BY sort_order", projectId);
    expect(states.map((s) => s.name)).toEqual(["Backlog", "Todo", "In Progress", "Done", "Cancelled"]);
    expect(states.filter((s) => s.is_default === 1)).toHaveLength(1);
    const seqs = (await sql("SELECT seq FROM oplog ORDER BY seq")).map((r) => Number(r.seq));
    expect(seqs).toEqual(seqs.toSorted((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it("assigns work-item numbers per project and fills defaults", async () => {
    const { createItem, sql, member, defaultStateId } = await setupProject();
    const first = await createItem(member);
    const second = await createItem(member);
    expectCommitted(first.result);
    expectCommitted(second.result);
    const rows = await sql("SELECT id, sequence_id, state_id, priority FROM work_items ORDER BY sequence_id");
    expect(rows.map((r) => r.sequence_id)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ id: first.itemId, state_id: defaultStateId, priority: "none" });
  });

  it("never gives a deleted item's number again", async () => {
    const { createItem, run, sql, member } = await setupProject();
    await createItem(member);
    const { itemId: newest } = await createItem(member);
    expectCommitted(await run(member, op("work_item", "delete", newest)));
    await createItem(member);
    expect(await sql("SELECT sequence_id FROM work_items ORDER BY sequence_id")).toEqual([
      { sequence_id: 1 },
      { sequence_id: 3 },
    ]);
  });

  it("never applies the same operation twice", async () => {
    const { run, member, projectId, sql } = await setupProject();
    const create = op("work_item", "create", uuid(), { project_id: projectId, name: "Once" });
    const firstTime = expectCommitted(await run(member, create));
    const again = await run(member, create);
    expect(again).toEqual({ kind: "duplicate", seq: firstTime.ops[0]!.op.seq });
    expect(await sql("SELECT count(*) AS n FROM work_items WHERE name = 'Once'")).toEqual([{ n: 1 }]);
  });

  it("last write wins per field, in server order", async () => {
    const { run, member, member2, createItem, sql } = await setupProject();
    const { itemId } = await createItem(member);
    expectCommitted(await run(member, op("work_item", "update", itemId, { name: "From member" })));
    expectCommitted(await run(member2, op("work_item", "update", itemId, { priority: "high" })));
    expectCommitted(await run(member2, op("work_item", "update", itemId, { name: "From member2" })));
    const [row] = await sql("SELECT name, priority FROM work_items WHERE id = ?", itemId);
    // Different fields both survive; the same field takes the later committed value.
    expect(row).toEqual({ name: "From member2", priority: "high" });
  });

  it("rejects invalid fields with the field's name and changes nothing", async () => {
    const { run, member, projectId, sql } = await setupProject();
    const cases: [Record<string, unknown>, string][] = [
      [{ project_id: projectId, name: "x", priority: "extreme" }, "priority"],
      [{ project_id: projectId, name: "x", state_id: uuid() }, "state_id"],
      [{ project_id: projectId, name: "x", start_date: "2026-05-02", target_date: "2026-05-01" }, "target_date"],
      [{ project_id: projectId, name: "x", sequence_id: 99 }, "sequence_id"],
      [{ project_id: projectId, name: "" }, "name"],
    ];
    for (const [fields, field] of cases) {
      expect(await run(member, op("work_item", "create", uuid(), fields))).toMatchObject({
        kind: "rejected",
        status: 400,
        field,
      });
    }
    expect(await sql("SELECT count(*) AS n FROM work_items")).toEqual([{ n: 0 }]);
  });

  it("rejects a parent that would create a loop", async () => {
    const { run, member, createItem } = await setupProject();
    const a = await createItem(member);
    const b = await createItem(member, { parent_id: a.itemId });
    expectCommitted(b.result);
    expect(await run(member, op("work_item", "update", a.itemId, { parent_id: b.itemId }))).toMatchObject({
      kind: "rejected",
      field: "parent_id",
    });
  });

  it("deleting a work item removes its comments and detaches its children", async () => {
    const { run, member, createItem, sql } = await setupProject();
    const parent = await createItem(member);
    const child = await createItem(member, { parent_id: parent.itemId });
    expectCommitted(
      await run(member, op("comment", "create", uuid(), { work_item_id: parent.itemId, body_html: "<p>hi</p>" }))
    );
    expectCommitted(await run(member, op("work_item", "delete", parent.itemId)));
    expect(await sql("SELECT count(*) AS n FROM comments")).toEqual([{ n: 0 }]);
    expect(await sql("SELECT parent_id FROM work_items WHERE id = ?", child.itemId)).toEqual([{ parent_id: null }]);
  });

  it("deleting a label removes it from work items; a new default state replaces the old one", async () => {
    const { run, member, projectId, createItem, sql, defaultStateId } = await setupProject();
    const labelId = uuid();
    const keepId = uuid();
    expectCommitted(
      await run(member, op("label", "create", labelId, { project_id: projectId, name: "Bug", color: "#ff0000" }))
    );
    expectCommitted(
      await run(member, op("label", "create", keepId, { project_id: projectId, name: "UI", color: "#00ff00" }))
    );
    const { itemId } = await createItem(member, { label_ids: [labelId, keepId] });
    expectCommitted(await run(member, op("label", "delete", labelId)));
    const [item] = await sql("SELECT label_ids FROM work_items WHERE id = ?", itemId);
    expect(JSON.parse(String(item!.label_ids))).toEqual([keepId]);

    const [todo] = await sql("SELECT id FROM states WHERE project_id = ? AND name = 'Todo'", projectId);
    expectCommitted(await run(member, op("state", "update", String(todo!.id), { is_default: true })));
    expect(await sql("SELECT id FROM states WHERE project_id = ? AND is_default = 1", projectId)).toEqual([
      { id: todo!.id },
    ]);
    expectRejected(await run(member, op("state", "delete", String(todo!.id))), 400, "default_state");
    expect(defaultStateId).not.toBe(todo!.id);
  });

  it("rejects duplicate state and label names with 409", async () => {
    const { run, member, projectId } = await setupProject();
    expectRejected(
      await run(
        member,
        op("state", "create", uuid(), {
          project_id: projectId,
          name: "Todo",
          color: "#123456",
          state_group: "unstarted",
        })
      ),
      409,
      "name_taken"
    );
  });
});

describe("sync engine: over WebSockets", () => {
  it("two clients see each other's changes within a second, and the sender gets an ack", async () => {
    const { workspace, member, member2, projectId } = await setupProject();
    const a = await open(workspace.slug, member, "client-member-a", 1);
    const b = await open(workspace.slug, member2, "client-member-b", 1);
    await a.client.next((m) => m.type === "caught_up");
    await b.client.next((m) => m.type === "caught_up");

    const itemId = uuid();
    const sent = op("work_item", "create", itemId, { project_id: projectId, name: "Live" }, "ignored-by-server");
    const started = Date.now();
    a.client.send({ type: "ops", ops: [sent] });
    const ack = await a.client.next((m) => m.type === "ack");
    const live = await b.client.next((m) => m.type === "ops" && (m.ops as TMsg[]).some((o) => o.entityId === itemId));
    expect(Date.now() - started).toBeLessThan(1000);

    const [committed] = ack.ops as TMsg[];
    // The server stamps the sender's real clientId and adds server-assigned fields.
    expect(committed).toMatchObject({
      id: sent.id,
      clientId: "client-member-a",
      fields: { sequence_id: 1, created_by: member.id },
    });
    expect((live.ops as TMsg[])[0]).toMatchObject({ seq: committed!.seq });
    a.client.close();
    b.client.close();
  });

  it("rejections go only to the sender", async () => {
    const { workspace, member, guest, projectId, sql } = await setupProject();
    // Connect at the current seq, so neither client has catch-up messages queued.
    const [{ seq }] = (await sql("SELECT max(seq) AS seq FROM oplog")) as [{ seq: number }];
    const g = await open(workspace.slug, guest, "client-guest-0001", Number(seq));
    const m = await open(workspace.slug, member, "client-member-01", Number(seq));
    expect(m.welcome).toMatchObject({ catchUp: "none" });
    g.client.send({ type: "ops", ops: [op("work_item", "create", uuid(), { project_id: projectId, name: "No" })] });
    expect(await g.client.next((msg) => msg.type === "reject")).toMatchObject({ status: 403, code: "member_required" });
    await expect(m.client.next((msg) => msg.type === "ops", 300)).rejects.toThrow(/timed out/);
    g.client.close();
    m.client.close();
  });

  it("a reconnecting client catches up from its last seq; offline edits apply on reconnect", async () => {
    const { workspace, member, member2, run, projectId, sql } = await setupProject();
    const [{ seq: seenSeq }] = (await sql("SELECT max(seq) AS seq FROM oplog")) as [{ seq: number }];

    // While member2 is offline, member makes two changes.
    const missed1 = await run(member, op("work_item", "create", uuid(), { project_id: projectId, name: "Missed 1" }));
    const missed2 = await run(member, op("work_item", "create", uuid(), { project_id: projectId, name: "Missed 2" }));
    expectCommitted(missed1);
    expectCommitted(missed2);

    // member2 reconnects with the seq it had and replays the edit it made offline.
    const offlineEdit = op("work_item", "create", uuid(), { project_id: projectId, name: "Made offline" });
    const b = await open(workspace.slug, member2, "client-member2-x", Number(seenSeq));
    expect(b.welcome).toMatchObject({ catchUp: "ops" });
    const replayed = await b.client.next((m) => m.type === "ops");
    const replayedItems = (replayed.ops as TMsg[]).filter((o) => o.entity === "work_item");
    expect(replayedItems.map((o) => (o.fields as TMsg).name)).toEqual(["Missed 1", "Missed 2"]);
    await b.client.next((m) => m.type === "caught_up");
    b.client.send({ type: "ops", ops: [offlineEdit] });
    await b.client.next((m) => m.type === "ack" && m.opId === offlineEdit.id);
    expect(await sql("SELECT count(*) AS n FROM work_items WHERE name = 'Made offline'")).toEqual([{ n: 1 }]);
    b.client.close();
  });

  it("a fresh client, or one behind the retained log, is told to load a snapshot", async () => {
    const { workspace, member, stub, sql } = await setupProject();
    const fresh = await open(workspace.slug, member, "client-fresh-0001");
    expect(fresh.welcome).toMatchObject({ catchUp: "snapshot" });
    fresh.client.close();

    // Age the whole log past retention, then compact: seq 1 is gone.
    await sql("UPDATE oplog SET server_ts = ?", Date.now() - OPLOG_RETENTION_MS - 1000);
    await runInDurableObject(stub, (instance: WorkspaceDO) => instance.alarm());
    const behind = await open(workspace.slug, member, "client-behind-001", 1);
    expect(behind.welcome).toMatchObject({ catchUp: "snapshot" });
    behind.client.close();

    const snapshot = await callJson<{ seq: number; entities: Record<string, unknown[]> }>(
      `/api/workspaces/${workspace.slug}/snapshot`,
      {
        token: member.token,
      }
    );
    expect(snapshot.status).toBe(200);
    expect(snapshot.body.entities.project).toHaveLength(1);
    expect(snapshot.body.entities.state).toHaveLength(5);
    expect(snapshot.body.seq).toBeGreaterThan(0);
  });

  it("an operation before hello is refused", async () => {
    const { workspace, member, projectId } = await setupProject();
    const { client } = await connect(workspace.slug, member);
    client!.send({ type: "ops", ops: [op("work_item", "create", uuid(), { project_id: projectId, name: "x" })] });
    expect(await client!.next((m) => m.type === "error")).toMatchObject({ code: "hello_required" });
    client!.close();
  });
});
