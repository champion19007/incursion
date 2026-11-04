/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { describe, expect, it } from "vitest";
import { createSqliteIssueCache, SCHEMA_VERSION } from "./sqlite-store";
import { createMemoryIssueCache, openMemoryDatabase } from "./test-utils";

const A1 = { workspaceSlug: "acme", projectId: "p1" };
const A2 = { workspaceSlug: "acme", projectId: "p2" };
const B1 = { workspaceSlug: "beta", projectId: "p1" };

describe("sqlite issue cache", () => {
  it("scopes rows by workspace and project", async () => {
    const cache = await createMemoryIssueCache();
    await cache.upsertIssues(A1, [{ id: "i1", name: "acme p1" }]);
    await cache.upsertIssues(A2, [{ id: "i1", name: "acme p2" }]);
    await cache.upsertIssues(B1, [{ id: "i1", name: "beta p1" }]);

    expect(await cache.getIssues(A1)).toEqual([{ id: "i1", name: "acme p1" }]);
    expect(await cache.getIssues(A2)).toEqual([{ id: "i1", name: "acme p2" }]);
    expect(await cache.getIssues(B1)).toEqual([{ id: "i1", name: "beta p1" }]);

    await cache.deleteIssues(A1, ["i1"]);
    expect(await cache.getIssues(A1)).toEqual([]);
    expect(await cache.getIssues(B1)).toHaveLength(1);
  });

  it("refuses calls without a workspace or project", async () => {
    const cache = await createMemoryIssueCache();
    await expect(cache.getIssues({ workspaceSlug: "", projectId: "p1" })).rejects.toThrow();
    await expect(cache.upsertIssues({ workspaceSlug: "acme", projectId: "" }, [{ id: "x" }])).rejects.toThrow();
  });

  it("merges partial rows instead of replacing them", async () => {
    const cache = await createMemoryIssueCache();
    await cache.upsertIssues(A1, [{ id: "i1", name: "Old", type_id: "story", updated_at: "2026-01-01T00:00:00Z" }]);
    await cache.upsertIssues(A1, [{ id: "i1", name: "New", updated_at: "2026-01-02T00:00:00Z" }]);
    expect(await cache.getIssues(A1, ["i1"])).toEqual([
      { id: "i1", name: "New", type_id: "story", updated_at: "2026-01-02T00:00:00Z" },
    ]);
  });

  it("reads selected ids only", async () => {
    const cache = await createMemoryIssueCache();
    await cache.upsertIssues(A1, [{ id: "a" }, { id: "b" }, { id: "c" }]);
    const ids = sortBy((await cache.getIssues(A1, ["a", "c", "missing"])).map((row) => row.id));
    expect(ids).toEqual(["a", "c"]);
    expect(await cache.getIssues(A1, [])).toEqual([]);
  });

  it("keeps sync state per project", async () => {
    const cache = await createMemoryIssueCache();
    await cache.setLastSyncedAt(A1, "2026-11-01T00:00:00.000Z");
    expect(await cache.getLastSyncedAt(A1)).toBe("2026-11-01T00:00:00.000Z");
    expect(await cache.getLastSyncedAt(A2)).toBeUndefined();
    await cache.setSyncValue(A1, "k", "v");
    expect(await cache.getSyncValue(A1, "k")).toBe("v");
    expect(await cache.getSyncValue(B1, "k")).toBeUndefined();
  });

  it("stores view snapshots and evicts the oldest beyond the limit", async () => {
    const cache = await createMemoryIssueCache();
    const skeleton = { results: ["i1"], total_count: 1 } as never;
    await Promise.all(Array.from({ length: 25 }, (_, i) => cache.putView(A1, `view-${i}`, skeleton, 1000 + i)));
    expect(await cache.getView(A1, "view-24")).toEqual({ skeleton, cachedAt: 1024 });
    expect(await cache.getView(A1, "view-0")).toBeUndefined();
    expect(await cache.getView(A2, "view-24")).toBeUndefined();
  });

  it("clears projects, lost workspaces and everything", async () => {
    const cache = await createMemoryIssueCache();
    await Promise.all(
      [A1, A2, B1].flatMap((scope) => [
        cache.upsertIssues(scope, [{ id: "i" }]),
        cache.setLastSyncedAt(scope, "2026-11-01T00:00:00.000Z"),
        cache.putView(scope, "v", { results: [] } as never, 1),
      ])
    );
    await cache.clearProject(A2);
    expect(await cache.getIssues(A2)).toEqual([]);
    expect(await cache.getLastSyncedAt(A2)).toBeUndefined();
    expect(await cache.getIssues(A1)).toHaveLength(1);

    await cache.clearWorkspacesExcept(["acme"]);
    expect(await cache.getIssues(B1)).toEqual([]);
    expect(await cache.getView(B1, "v")).toBeUndefined();
    expect(await cache.getIssues(A1)).toHaveLength(1);

    await cache.setOwner("user-1");
    await cache.clearAll();
    expect(await cache.getIssues(A1)).toEqual([]);
    expect(await cache.getOwner()).toBeUndefined();
  });

  it("rebuilds the schema when the stored version differs", async () => {
    const db = await openMemoryDatabase();
    const first = createSqliteIssueCache(db);
    await first.upsertIssues(A1, [{ id: "i1" }]);
    db.exec({ sql: `PRAGMA user_version = ${SCHEMA_VERSION + 1}` });
    const second = createSqliteIssueCache(db);
    expect(await second.getIssues(A1)).toEqual([]);
  });
});
