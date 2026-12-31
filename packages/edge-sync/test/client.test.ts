// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SyncClient, type TRejection, type TSyncClientOptions, type TSyncStatus } from "../src/client";
import { CLIENT_SCHEMA_VERSION } from "../src/client-schema";
import { TABLES_CHILDREN_FIRST, type TSqlLike } from "../src/apply";
import type { TCommittedOp, TSnapshot } from "../src/types";
import { committed, FakeSocket, memoryDb, projectFixture, workItemFields } from "./fakes";

const PROJECT = "project-0000-0001";
const STATE = "state-00000-0001";
const USER = "user-self";

type TSetup = {
  sql: TSqlLike;
  client: SyncClient;
  sockets: FakeSocket[];
  rejections: TRejection[];
  statuses: TSyncStatus[];
  snapshot: { value: TSnapshot };
};

const setup = async (sql?: TSqlLike, extra: Partial<TSyncClientOptions> = {}): Promise<TSetup> => {
  const db = sql ?? (await memoryDb());
  const sockets: FakeSocket[] = [];
  const rejections: TRejection[] = [];
  const statuses: TSyncStatus[] = [];
  const snapshot = {
    value: {
      schemaVersion: 2,
      seq: 0,
      entities: { project: [], project_member: [], state: [], label: [], work_item: [], comment: [] },
    } as TSnapshot,
  };
  const client = new SyncClient({
    sql: db,
    userId: USER,
    clientId: "client-self-0001",
    openSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    fetchSnapshot: async () => snapshot.value,
    onReject: (r) => rejections.push(r),
    onStatus: (s) => statuses.push(s),
    backoff: { minMs: 1000, maxMs: 8000 },
    ...extra,
  });
  return { sql: db, client, sockets, rejections, statuses, snapshot };
};

/** Connects, says hello and receives a welcome with no catch-up needed. */
const goLive = async (t: TSetup) => {
  t.client.start();
  const socket = t.sockets.at(-1)!;
  socket.open();
  socket.receive({ type: "welcome", seq: t.client.lastSeq, catchUp: "none" });
  await t.client.whenIdle();
  return socket;
};

/** Seeds the confirmed copy with a project and its default state. */
const seed = async (t: TSetup, socket: FakeSocket) => {
  socket.receive({ type: "ops", ops: projectFixture(PROJECT, STATE) });
  await t.client.whenIdle();
};

const items = (t: TSetup, table = "work_items") => t.client.query(`SELECT * FROM ${table} ORDER BY sequence_id`);

describe("sync client", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.useRealTimers());

  it("sets a new copy up in one save to disk", async () => {
    const db = await memoryDb();
    const ran: string[] = [];
    await setup({
      exec: (query, ...bindings) => {
        ran.push(query);
        return db.exec(query, ...bindings);
      },
    });
    expect(ran.filter((query) => /^(BEGIN|COMMIT)$/.test(query))).toEqual(["BEGIN", "COMMIT"]);
    expect([ran.at(0), ran.at(-1)]).toEqual(["BEGIN", "COMMIT"]);
  });

  it("says hello with its last seq and goes live", async () => {
    const t = await setup();
    const socket = await goLive(t);
    expect(socket.sent[0]).toEqual({
      type: "hello",
      clientId: "client-self-0001",
      lastSeq: 0,
      schema: CLIENT_SCHEMA_VERSION,
    });
    expect(t.statuses).toEqual(["connecting", "live"]);
  });

  it("stops and reports when the server says its code is outdated, without reconnecting", async () => {
    vi.useFakeTimers();
    let outdated = 0;
    const t = await setup(undefined, { onOutdated: () => (outdated += 1) });
    t.client.start();
    const socket = t.sockets.at(-1)!;
    socket.open();
    socket.receive({ type: "reload" });
    await t.client.whenIdle();
    expect(outdated).toBe(1);
    expect(socket.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.sockets).toHaveLength(1);
  });

  it("shows an edit at once, sends it, and replaces it with the server's version on ack", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);

    const op = t.client.mutate("work_item", "create", "item-000000-0001", { project_id: PROJECT, name: "Mine" });
    // Visible immediately, with local defaults (provisional number, default state).
    expect(items(t)).toEqual([
      expect.objectContaining({ id: "item-000000-0001", name: "Mine", sequence_id: 1, state_id: STATE }),
    ]);
    expect(socket.sentOps().map((o) => o.id)).toEqual([op.id]);
    expect(t.client.pending).toHaveLength(1);

    const serverVersion = committed(
      "work_item",
      "create",
      "item-000000-0001",
      workItemFields(PROJECT, STATE, { name: "Mine", sequence_id: 7, created_by: USER }),
      { id: op.id }
    );
    socket.receive({ type: "ack", opId: op.id, ops: [serverVersion] });
    await t.client.whenIdle();
    expect(items(t)).toEqual([expect.objectContaining({ name: "Mine", sequence_id: 7 })]);
    expect(t.client.pending).toEqual([]);
    expect(t.client.lastSeq).toBe(serverVersion.seq);
  });

  it("shows a new link at once, in its work item's project", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    t.client.mutate("work_item", "create", "item-000000-0001", { project_id: PROJECT, name: "Mine" });
    t.client.mutate("work_item_link", "create", "link-000000-0001", {
      work_item_id: "item-000000-0001",
      url: "https://example.com/1",
    });
    expect(t.client.query("SELECT project_id, title FROM work_item_links")).toEqual([
      { project_id: PROJECT, title: "" },
    ]);
  });

  it("shows a new reaction at once, as its maker's, on a work item and on a comment", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);

    t.client.mutate("work_item", "create", "item-0001", { project_id: PROJECT, name: "Task" });
    t.client.mutate("reaction", "create", "reaction-0001", { work_item_id: "item-0001", reaction: "128077" });
    t.client.mutate("reaction", "create", "reaction-0002", {
      work_item_id: "item-0001",
      comment_id: "comment-0001",
      reaction: "127881",
    });
    expect(t.client.query("SELECT id, project_id, comment_id, user_id FROM reactions ORDER BY id")).toEqual([
      { id: "reaction-0001", project_id: PROJECT, comment_id: null, user_id: USER },
      { id: "reaction-0002", project_id: PROJECT, comment_id: "comment-0001", user_id: USER },
    ]);
  });

  it("shows a new favourite at once, as its maker's", async () => {
    const t = await setup();
    await goLive(t);
    t.client.mutate("favorite", "create", "fav-0000000-0001", {
      entity_type: "issue",
      entity_identifier: "item-000000-0001",
      project_id: PROJECT,
    });
    expect(t.client.query("SELECT user_id, entity_type FROM favorites")).toEqual([
      { user_id: USER, entity_type: "issue" },
    ]);
  });

  it("keeps edits made offline, across a restart, and sends them in order on reconnect", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    socket.close();
    const a = t.client.mutate("work_item", "create", "item-000000-0002", { project_id: PROJECT, name: "Offline A" });
    const b = t.client.mutate("work_item", "update", "item-000000-0002", { name: "Offline A, renamed" });
    t.client.stop();

    // A new client on the same database (a page reload) still has both edits.
    const reloaded = await setup(t.sql);
    expect(reloaded.client.pending.map((o) => o.id)).toEqual([a.id, b.id]);
    expect(reloaded.client.query("SELECT name FROM work_items")).toEqual([{ name: "Offline A, renamed" }]);
    const next = await goLive(reloaded);
    expect(next.sentOps().map((o) => o.id)).toEqual([a.id, b.id]);
  });

  it("keeps unsent edits when an app upgrade resets the local copy", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    socket.close();
    const edit = t.client.mutate("project", "update", PROJECT, { name: "Renamed before upgrade" });
    t.client.stop();
    // Simulate a copy written by an older version of the app.
    t.sql.exec("UPDATE sync_meta SET value = '0' WHERE key = 'schema'");

    const upgraded = await setup(t.sql);
    expect(upgraded.client.lastSeq).toBe(0);
    expect(upgraded.client.pending.map((o) => o.id)).toEqual([edit.id]);
    const next = await goLive(upgraded);
    expect(next.sentOps().map((o) => o.id)).toEqual([edit.id]);
  });

  it("rolls back an edit the server rejects and reports it", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    socket.receive({
      type: "ops",
      ops: [committed("work_item", "create", "item-000000-0003", workItemFields(PROJECT, STATE, { name: "Original" }))],
    });
    await t.client.whenIdle();

    const op = t.client.mutate("work_item", "update", "item-000000-0003", { name: "Not allowed" });
    expect(t.client.query("SELECT name FROM work_items")).toEqual([{ name: "Not allowed" }]);
    socket.receive({ type: "reject", opId: op.id, status: 403, code: "member_required" });
    await t.client.whenIdle();
    expect(t.client.query("SELECT name FROM work_items")).toEqual([{ name: "Original" }]);
    expect(t.rejections).toEqual([{ op, status: 403, code: "member_required" }]);
    expect(t.client.pending).toEqual([]);
  });

  it("reports a refusal before announcing the change", async () => {
    const events: string[] = [];
    const t = await setup(undefined, {
      onReject: () => events.push("reject"),
      onChange: () => events.push("change"),
    });
    const socket = await goLive(t);
    await seed(t, socket);
    const op = t.client.mutate("label", "create", "label-00000-0009", {
      project_id: PROJECT,
      name: "X",
      color: "#000000",
    });
    events.length = 0;
    socket.receive({ type: "reject", opId: op.id, status: 403, code: "project_admin_required" });
    await t.client.whenIdle();
    expect(events).toEqual(["reject", "change"]);
  });

  it("applies others' changes underneath my pending edits, field by field", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    socket.receive({
      type: "ops",
      ops: [committed("work_item", "create", "item-000000-0004", workItemFields(PROJECT, STATE))],
    });
    await t.client.whenIdle();

    const mine = t.client.mutate("work_item", "update", "item-000000-0004", { name: "My name" });
    // Someone else changes another field and the same field before my edit is confirmed.
    socket.receive({
      type: "ops",
      ops: [
        committed("work_item", "update", "item-000000-0004", { priority: "high", updated_at: 2 }),
        committed("work_item", "update", "item-000000-0004", { name: "Their name", updated_at: 2 }),
      ],
    });
    await t.client.whenIdle();
    // My pending edit is newer and will be committed after theirs, so it shows on top.
    expect(t.client.query("SELECT name, priority FROM work_items")).toEqual([{ name: "My name", priority: "high" }]);
    // The confirmed copy holds only what the server committed.
    expect(t.client.query("SELECT name FROM s_work_items")).toEqual([{ name: "Their name" }]);

    socket.receive({
      type: "ack",
      opId: mine.id,
      ops: [committed("work_item", "update", "item-000000-0004", { name: "My name", updated_at: 3 }, { id: mine.id })],
    });
    await t.client.whenIdle();
    expect(t.client.query("SELECT name, priority FROM work_items")).toEqual([{ name: "My name", priority: "high" }]);
  });

  it("skips entities and fields from a newer server instead of failing", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    const future = committed(
      "work_item",
      "create",
      "item-000000-0042",
      workItemFields(PROJECT, STATE, { story_points: 5 })
    );
    const unknownEntity = {
      ...committed("project", "create", "x", {}),
      entity: "sprint_board",
    } as unknown as TCommittedOp;
    socket.receive({ type: "ops", ops: [unknownEntity, future] });
    await t.client.whenIdle();
    expect(t.client.query("SELECT id FROM work_items")).toEqual([{ id: "item-000000-0042" }]);
    // Skipped operations still count: the copy does not ask for them again.
    expect(t.client.lastSeq).toBe(Math.max(future.seq, unknownEntity.seq));
  });

  it("ignores operations it has already applied", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    const op = committed("work_item", "create", "item-000000-0005", workItemFields(PROJECT, STATE));
    socket.receive({ type: "ops", ops: [op] });
    socket.receive({ type: "ops", ops: [op] });
    await t.client.whenIdle();
    expect(items(t)).toHaveLength(1);
  });

  it("drops the pending edit on a duplicate ack", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    const op = t.client.mutate("label", "create", "label-00000-0001", {
      project_id: PROJECT,
      name: "Bug",
      color: "#ff0000",
    });
    socket.receive({ type: "ack", opId: op.id, ops: [], duplicateOfSeq: 5 });
    await t.client.whenIdle();
    expect(t.client.pending).toEqual([]);
  });

  it("refreshes only the rows an edit touched, ending with what a full rebuild gives", async () => {
    // A waiting create takes its dates from the clock each time it is applied, so the clock stands still here.
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    const itemId = (n: number) => `item-other-${String(n).padStart(5, "0")}`;
    socket.receive({
      type: "ops",
      ops: Array.from({ length: 300 }, (_, n) =>
        committed("work_item", "create", itemId(n), workItemFields(PROJECT, STATE, { sequence_id: n + 1 }))
      ),
    });
    await t.client.whenIdle();
    const written = () => Number(t.client.query("SELECT total_changes() AS n")[0]!.n);
    const view = () => TABLES_CHILDREN_FIRST.map((table) => t.client.query(`SELECT * FROM ${table}`));
    const expectSameAsRebuild = () => {
      const refreshed = view();
      (t.client as unknown as { rebuildView(): void }).rebuildView();
      expect(refreshed).toEqual(view());
    };
    const ack = async (opId: string, ops: TCommittedOp[]) => {
      const before = written();
      socket.receive({ type: "ack", opId, ops });
      await t.client.whenIdle();
      const rows = written() - before;
      expectSameAsRebuild();
      return rows;
    };

    // Three edits wait together; someone else's edits arrive under them.
    const rename = t.client.mutate("work_item", "update", itemId(5), { name: "Mine" });
    const create = t.client.mutate("work_item", "create", "item-mine-00001", { project_id: PROJECT, name: "New" });
    const later = t.client.mutate("work_item", "update", "item-mine-00001", { priority: "high" });
    socket.receive({
      type: "ops",
      ops: [
        committed("work_item", "update", itemId(5), { name: "Theirs", priority: "low" }),
        committed("work_item", "create", itemId(300), workItemFields(PROJECT, STATE, { sequence_id: 301 })),
      ],
    });
    await t.client.whenIdle();
    expect(t.client.query("SELECT name, priority FROM work_items WHERE id = ?", itemId(5))).toEqual([
      { name: "Mine", priority: "low" },
    ]);
    expectSameAsRebuild();

    expect(await ack(rename.id, [committed("work_item", "update", itemId(5), { name: "Mine" })])).toBeLessThan(20);
    const fields = workItemFields(PROJECT, STATE, { sequence_id: 302, name: "New" });
    expect(await ack(create.id, [committed("work_item", "create", "item-mine-00001", fields)])).toBeLessThan(20);
    expect(
      await ack(later.id, [committed("work_item", "update", "item-mine-00001", { priority: "high" })])
    ).toBeLessThan(20);

    // These change other rows too, so they take the full rebuild.
    const remove = t.client.mutate("work_item", "delete", itemId(7));
    await ack(remove.id, [committed("work_item", "delete", itemId(7), {})]);
    expect(t.client.query("SELECT id FROM work_items WHERE id = ?", itemId(7))).toEqual([]);
    const state = { project_id: PROJECT, name: "Todo", color: "#fff", state_group: "unstarted", sort_order: 1 };
    const makeDefault = t.client.mutate("state", "create", "state-00000-0002", { ...state, is_default: true });
    await ack(makeDefault.id, [
      committed("state", "create", "state-00000-0002", {
        ...state,
        is_default: 1,
        created_by: USER,
        created_at: 1,
        updated_at: 1,
      }),
    ]);
    expect(t.client.query("SELECT id FROM states WHERE is_default = 1")).toEqual([{ id: "state-00000-0002" }]);
  });

  it("loads a snapshot when told to, keeping pending edits on top", async () => {
    const t = await setup();
    t.client.mutate("project", "update", PROJECT, { name: "Renamed offline" });
    t.snapshot.value = {
      schemaVersion: 2,
      seq: 40,
      entities: {
        project: [
          {
            id: PROJECT,
            name: "Alpha",
            identifier: "ALP",
            description: "",
            network: 2,
            guest_view_all_features: 0,
            archived_at: null,
            created_by: "u",
            created_at: 1,
            updated_at: 1,
          },
        ],
        project_member: [],
        state: [],
        label: [],
        work_item: [],
        comment: [],
      },
    };
    t.client.start();
    const socket = t.sockets.at(-1)!;
    socket.open();
    socket.receive({ type: "welcome", seq: 40, catchUp: "snapshot" });
    await t.client.whenIdle();
    expect(t.client.lastSeq).toBe(40);
    expect(t.client.query("SELECT name FROM s_projects")).toEqual([{ name: "Alpha" }]);
    expect(t.client.query("SELECT name FROM projects")).toEqual([{ name: "Renamed offline" }]);
    expect(socket.sentOps()).toHaveLength(1);
  });

  it("while catching up, waits for caught_up before resending pending edits", async () => {
    const t = await setup();
    t.client.mutate("project", "create", "project-0000-0009", { name: "Queued", identifier: "QUE" });
    t.client.start();
    const socket = t.sockets.at(-1)!;
    socket.open();
    socket.receive({ type: "welcome", seq: 10, catchUp: "ops" });
    await t.client.whenIdle();
    expect(t.client.connectionStatus).toBe("catching_up");
    expect(socket.sentOps()).toEqual([]);
    socket.receive({ type: "caught_up", seq: 10 });
    await t.client.whenIdle();
    expect(t.client.connectionStatus).toBe("live");
    expect(socket.sentOps()).toHaveLength(1);
  });

  it("shows a new checklist item at once, last and unticked, and drops it with its work item", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    socket.receive({
      type: "ops",
      ops: [committed("work_item", "create", "item-000000-0007", workItemFields(PROJECT, STATE))],
    });
    await t.client.whenIdle();
    t.client.mutate("checklist_item", "create", "check-00000-0001", { work_item_id: "item-000000-0007", text: "A" });
    t.client.mutate("checklist_item", "create", "check-00000-0002", { work_item_id: "item-000000-0007", text: "B" });
    expect(
      t.client.query("SELECT text, done, sort_order, project_id FROM checklist_items ORDER BY sort_order")
    ).toEqual([
      { text: "A", done: 0, sort_order: 65_535, project_id: PROJECT },
      { text: "B", done: 0, sort_order: 131_070, project_id: PROJECT },
    ]);
    socket.receive({ type: "ops", ops: [committed("work_item", "delete", "item-000000-0007", {})] });
    await t.client.whenIdle();
    expect(t.client.query("SELECT count(*) AS n FROM s_checklist_items")).toEqual([{ n: 0 }]);
  });

  it("applies a server-side project delete with its cascades", async () => {
    const t = await setup();
    const socket = await goLive(t);
    await seed(t, socket);
    socket.receive({
      type: "ops",
      ops: [committed("work_item", "create", "item-000000-0006", workItemFields(PROJECT, STATE))],
    });
    socket.receive({ type: "ops", ops: [committed("project", "delete", PROJECT, {})] });
    await t.client.whenIdle();
    for (const table of ["projects", "states", "work_items", "s_projects", "s_states", "s_work_items"]) {
      expect(t.client.query(`SELECT count(*) AS n FROM ${table}`)).toEqual([{ n: 0 }]);
    }
  });

  it("saves edits made together once, and their answers once", async () => {
    const db = await memoryDb();
    let saves = 0;
    const t = await setup({
      exec: (query, ...bindings) => {
        if (query === "COMMIT") saves += 1;
        return db.exec(query, ...bindings);
      },
    });
    const socket = await goLive(t);
    await seed(t, socket);
    saves = 0;
    const ids = ["item-000000-0101", "item-000000-0102", "item-000000-0103"];
    const ops = t.client.mutateAll(
      ids.map((id) => ({
        entity: "work_item" as const,
        type: "create" as const,
        entityId: id,
        fields: { project_id: PROJECT, name: id },
      }))
    );
    expect(saves).toBe(1);
    expect(socket.sent.filter((m) => m.type === "ops")).toHaveLength(1);
    ops.forEach((op, i) =>
      socket.receive({
        type: "ack",
        opId: op.id,
        ops: [
          committed(
            "work_item",
            "create",
            ids[i]!,
            workItemFields(PROJECT, STATE, { name: ids[i], sequence_id: i + 5 })
          ),
        ],
      })
    );
    await t.client.whenIdle();
    expect(saves).toBe(2);
    expect(t.client.pending).toEqual([]);
    expect(items(t).map((row) => [row.id, row.sequence_id])).toEqual(ids.map((id, i) => [id, i + 5]));
    t.client.stop();
  });

  it("connects again and resends when the server falls silent", async () => {
    vi.useFakeTimers();
    const t = await setup();
    await goLive(t);
    const op = t.client.mutate("project", "create", "project-0000-0009", { name: "Quiet", identifier: "QUI" });
    vi.advanceTimersByTime(15_000);
    expect(t.client.connectionStatus).toBe("offline");
    vi.advanceTimersByTime(1000);
    const again = await goLive(t);
    expect(t.sockets).toHaveLength(2);
    expect(again.sentOps().map((o) => o.id)).toEqual([op.id]);
    t.client.stop();
  });

  it("reconnects with exponential backoff after the connection drops", async () => {
    vi.useFakeTimers();
    const t = await setup();
    await goLive(t);
    t.sockets.at(-1)!.close();
    expect(t.client.connectionStatus).toBe("offline");
    vi.advanceTimersByTime(999);
    expect(t.sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(2);
    // Second failure before any welcome: the wait doubles.
    t.sockets.at(-1)!.close();
    vi.advanceTimersByTime(1999);
    expect(t.sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(3);
    t.client.stop();
  });

  it("asks again, waiting longer each time, when the snapshot cannot be loaded", async () => {
    vi.useFakeTimers();
    const fetchSnapshot = vi.fn<() => Promise<TSnapshot>>().mockRejectedValue(new Error("snapshot: 500"));
    const t = await setup(undefined, { fetchSnapshot });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const connect = async () => {
      const socket = t.sockets.at(-1)!;
      socket.open();
      socket.receive({ type: "welcome", seq: 40, catchUp: "snapshot" });
      await t.client.whenIdle();
    };
    t.client.start();
    await connect();
    expect(t.client.connectionStatus).toBe("offline");
    vi.advanceTimersByTime(1000);
    expect(t.sockets).toHaveLength(2);
    await connect();
    vi.advanceTimersByTime(1999);
    expect(t.sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(3);
    fetchSnapshot.mockResolvedValue(t.snapshot.value);
    await connect();
    expect(t.client.connectionStatus).toBe("live");
    t.client.stop();
    quiet.mockRestore();
  });

  it("stops cleanly and does not reconnect", async () => {
    vi.useFakeTimers();
    const t = await setup();
    await goLive(t);
    t.client.stop();
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(1);
  });
});
