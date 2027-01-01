// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Row and query counts of the busiest reads, so that work which grows with projects x rows cannot
// come back unnoticed. Counts, not timings: they do not depend on the machine.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { TSqlLike } from "@incursion/edge-sync";
import { SyncEngine } from "../src/workspace/sync/engine";
import { snapshotFor } from "../src/workspace/sync/model";
import { op, setupProject, uuid } from "./sync-helpers";

const PROJECTS = 5;
const ITEMS = 40;

const setupManyProjects = async () => {
  const p = await setupProject();
  const projectIds = [p.projectId];
  await runInDurableObject(p.stub, (_instance, state) => {
    const sql = state.storage.sql;
    const insert = (table: string, row: Record<string, SqlStorageValue>) => {
      const columns = Object.keys(row);
      sql.exec(
        `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        ...Object.values(row)
      );
    };
    const stamp = { created_by: p.member.id, created_at: 1, updated_at: 1 };
    const project = sql.exec("SELECT * FROM projects WHERE id = ?", p.projectId).one();
    const members = sql.exec("SELECT * FROM project_members WHERE project_id = ?", p.projectId).toArray();
    const initial = sql.exec("SELECT * FROM states WHERE id = ?", p.defaultStateId).one();
    for (let n = 1; n < PROJECTS; n++) {
      const id = uuid();
      projectIds.push(id);
      insert("projects", { ...project, id, name: `P${n}`, identifier: `P${n}` });
      for (const member of members) insert("project_members", { ...member, id: uuid(), project_id: id });
    }
    for (const project_id of projectIds) {
      const state_id = uuid();
      insert("states", { ...initial, id: state_id, project_id, name: "Counted", is_default: 0 });
      for (let n = 1; n <= ITEMS; n++) {
        const work_item_id = uuid();
        insert("work_items", {
          id: work_item_id,
          project_id,
          sequence_id: n,
          name: `Item ${n}`,
          description_html: "",
          state_id,
          priority: "none",
          sort_order: n,
          ...stamp,
        });
        insert("comments", { id: uuid(), project_id, work_item_id, body_html: "<p>Hi</p>", ...stamp });
      }
    }
  });
  return { ...p, projectIds };
};

const metered = (sql: SqlStorage) => {
  const cost = { queries: 0, read: 0 };
  const proxy: TSqlLike = {
    exec(query, ...bindings) {
      const cursor = sql.exec(query, ...(bindings as SqlStorageValue[]));
      const rows = cursor.toArray();
      cost.queries += 1;
      cost.read += cursor.rowsRead;
      return { toArray: () => rows };
    },
  };
  return { cost, proxy };
};

describe("query costs", () => {
  it("reads each comment about once for a snapshot, however many projects there are", async () => {
    const p = await setupManyProjects();
    await runInDurableObject(p.stub, (_instance, state) => {
      const { cost, proxy } = metered(state.storage.sql);
      const snapshot = snapshotFor(proxy, p.member.id);
      expect(snapshot.work_item).toHaveLength(PROJECTS * ITEMS);
      expect(snapshot.comment).toHaveLength(PROJECTS * ITEMS);
      expect(new Set(snapshot.comment.map((row) => row.project_id))).toEqual(new Set(p.projectIds));
      // Items and comments once each, plus small tables. One scan per project would read 1,000 comments.
      expect(cost.read).toBeLessThan(PROJECTS * ITEMS * 3);
    });
  });

  it("leaves projects the user is not in out of a snapshot", async () => {
    const p = await setupManyProjects();
    const hidden = p.projectIds[2]!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DELETE FROM project_members WHERE project_id = ? AND user_id = ?", hidden, p.member2.id);
      const snapshot = snapshotFor(metered(sql).proxy, p.member2.id);
      expect(snapshot.comment).toHaveLength((PROJECTS - 1) * ITEMS);
      expect(snapshot.comment.some((row) => row.project_id === hidden)).toBe(false);
    });
  });

  it("checks access once per kind of row, not once per replayed edit", async () => {
    const p = await setupProject();
    const itemId = uuid();
    await p.run(p.member, op("work_item", "create", itemId, { project_id: p.projectId, name: "Item" }));
    await runInDurableObject(p.stub, (instance, state) => {
      for (let n = 0; n < 50; n++) instance.submit(p.member.id, op("work_item", "update", itemId, { name: `N${n}` }));
      const { cost, proxy } = metered(state.storage.sql);
      const ops = new SyncEngine(state.storage, proxy).opsSince(p.member2.id, 0, 500);
      expect(ops.length).toBeGreaterThan(50);
      expect(cost.queries).toBeLessThan(30);
    });
  });

  it("finds sub-items through an index", async () => {
    const p = await setupProject();
    const plan = await p.sql("EXPLAIN QUERY PLAN UPDATE work_items SET parent_id = NULL WHERE parent_id = ?", "x");
    expect(String(plan[0]?.detail)).toContain("work_items_parent");
  });
});
