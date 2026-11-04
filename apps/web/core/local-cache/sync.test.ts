/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { describe, expect, it } from "vitest";
import { isViewStale, markProjectChanged, syncProjectIssues, SYNC_KEYS, type TSyncApi } from "./sync";
import { createMemoryIssueCache } from "./test-utils";
import type { TCachedIssue } from "./types";

const SCOPE = { workspaceSlug: "acme", projectId: "p1" };
const HOUR = 60 * 60 * 1000;

/** A fake server holding rows and deleted ids, answering like the two Django endpoints. */
const fakeServer = (rows: TCachedIssue[] = [], deleted: { id: string; at: string }[] = []) => {
  const calls: { kind: string; query: Record<string, unknown> }[] = [];
  const api: TSyncApi = {
    getChangedIssues: async (_scope, query) => {
      calls.push({ kind: "changed", query });
      const since = query.updated_at__gt ? Date.parse(query.updated_at__gt) : -Infinity;
      const matching = sortBy(
        rows.filter((row) => Date.parse(String(row.updated_at)) > since),
        (row) => Date.parse(String(row.updated_at))
      );
      const offset = query.cursor ? Number(query.cursor) : 0;
      const page = matching.slice(offset, offset + query.per_page);
      const more = offset + query.per_page < matching.length;
      return {
        results: page,
        next_page_results: more,
        next_cursor: more ? String(offset + query.per_page) : undefined,
      };
    },
    getDeletedIssueIds: async (_scope, query) => {
      calls.push({ kind: "deleted", query });
      const since = query.updated_at__gt ? Date.parse(query.updated_at__gt) : -Infinity;
      return deleted.filter((item) => Date.parse(item.at) > since).map((item) => item.id);
    },
  };
  return { api, calls, rows, deleted };
};

const row = (id: string, at: string, extra: Partial<TCachedIssue> = {}): TCachedIssue => ({
  id,
  name: id,
  updated_at: at,
  ...extra,
});

describe("syncProjectIssues", () => {
  it("does a full sync first and stores the newest server timestamp", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer([row("a", "2026-11-01T10:00:00Z"), row("b", "2026-11-01T11:00:00+01:00")]);
    const result = await syncProjectIssues(cache, server.api, SCOPE, { now: 1_000 });

    expect(result.full).toBe(true);
    expect(sortBy(result.changed.map((r) => r.id))).toEqual(["a", "b"]);
    expect(server.calls[0].query.updated_at__gt).toBeUndefined();
    expect(await cache.getLastSyncedAt(SCOPE)).toBe("2026-11-01T10:00:00.000Z");
    expect(await cache.getSyncValue(SCOPE, SYNC_KEYS.lastFullSync)).toBe("1000");
  });

  it("asks only for rows after the watermark minus the overlap and ignores unchanged overlap rows", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer([row("a", "2026-11-01T10:00:00Z")]);
    await syncProjectIssues(cache, server.api, SCOPE, { now: 1_000 });
    server.calls.length = 0;

    const again = await syncProjectIssues(cache, server.api, SCOPE, { now: 2_000, overlapMs: 60_000 });
    expect(again.full).toBe(false);
    expect(server.calls.find((c) => c.kind === "changed")?.query.updated_at__gt).toBe("2026-11-01T09:59:00.000Z");
    expect(again.hasChanges).toBe(false);

    server.rows.push(row("b", "2026-11-01T10:05:00Z"));
    server.rows[0] = row("a", "2026-11-01T10:06:00Z", { name: "renamed" });
    const third = await syncProjectIssues(cache, server.api, SCOPE, { now: 3_000 });
    expect(sortBy(third.changed.map((r) => r.id))).toEqual(["a", "b"]);
    expect((await cache.getIssues(SCOPE, ["a"]))[0].name).toBe("renamed");
    expect(await cache.getLastSyncedAt(SCOPE)).toBe("2026-11-01T10:06:00.000Z");
  });

  it("removes deleted and archived items reported since the watermark", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer([row("a", "2026-11-01T10:00:00Z"), row("b", "2026-11-01T10:00:00Z")]);
    await syncProjectIssues(cache, server.api, SCOPE, { now: 1_000 });

    server.rows.splice(1, 1);
    server.deleted.push({ id: "b", at: "2026-11-01T10:30:00Z" }, { id: "never-cached", at: "2026-11-01T10:30:00Z" });
    const result = await syncProjectIssues(cache, server.api, SCOPE, { now: 2_000 });
    expect(result.removedIds).toEqual(["b"]);
    expect(result.hasChanges).toBe(true);
    expect((await cache.getIssues(SCOPE)).map((r) => r.id)).toEqual(["a"]);
  });

  it("fetches every deleted id when asked (bulk deletes do not bump updated_at)", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer([row("a", "2026-11-01T10:00:00Z"), row("b", "2026-11-01T10:00:00Z")]);
    await syncProjectIssues(cache, server.api, SCOPE, { now: 1_000 });
    server.deleted.push({ id: "b", at: "2026-10-01T00:00:00Z" });

    const recentOnly = await syncProjectIssues(cache, server.api, SCOPE, { now: 2_000 });
    expect(recentOnly.removedIds).toEqual([]);
    const all = await syncProjectIssues(cache, server.api, SCOPE, { now: 3_000, includeAllDeleted: true });
    expect(all.removedIds).toEqual(["b"]);
  });

  it("reconciles against the full row list after the interval", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer([row("a", "2026-11-01T10:00:00Z"), row("b", "2026-11-01T10:00:00Z")]);
    await syncProjectIssues(cache, server.api, SCOPE, { now: 0 });
    server.rows.splice(1, 1); // vanished without a deleted record (e.g. access lost)

    const delta = await syncProjectIssues(cache, server.api, SCOPE, { now: HOUR, reconcileAfterMs: 6 * HOUR });
    expect(delta.full).toBe(false);
    expect(delta.removedIds).toEqual([]);
    const full = await syncProjectIssues(cache, server.api, SCOPE, { now: 7 * HOUR, reconcileAfterMs: 6 * HOUR });
    expect(full.full).toBe(true);
    expect(full.removedIds).toEqual(["b"]);
  });

  it("follows the cursor across pages", async () => {
    const cache = await createMemoryIssueCache();
    const rows = Array.from({ length: 25 }, (_, i) =>
      row(`i${i}`, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString())
    );
    const server = fakeServer(rows);
    const result = await syncProjectIssues(cache, server.api, SCOPE, { now: 1, perPage: 10 });
    expect(server.calls.filter((c) => c.kind === "changed")).toHaveLength(3);
    expect(result.changed).toHaveLength(25);
    expect(await cache.getIssues(SCOPE)).toHaveLength(25);
  });

  it("writes nothing when the session is no longer current", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer([row("a", "2026-11-01T10:00:00Z")]);
    const result = await syncProjectIssues(cache, server.api, SCOPE, { now: 1, isCurrent: () => false });
    expect(result.hasChanges).toBe(false);
    expect(await cache.getIssues(SCOPE)).toEqual([]);
    expect(await cache.getLastSyncedAt(SCOPE)).toBeUndefined();
  });

  it("keeps an empty project from re-running a full sync every time", async () => {
    const cache = await createMemoryIssueCache();
    const server = fakeServer();
    await syncProjectIssues(cache, server.api, SCOPE, { now: 1 });
    const next = await syncProjectIssues(cache, server.api, SCOPE, { now: 2 });
    expect(next.full).toBe(false);
  });
});

describe("view staleness", () => {
  it("marks snapshots older than the last change as stale", async () => {
    const cache = await createMemoryIssueCache();
    expect(await isViewStale(cache, SCOPE, 100)).toBe(false);
    await markProjectChanged(cache, SCOPE, 200);
    expect(await isViewStale(cache, SCOPE, 100)).toBe(true);
    expect(await isViewStale(cache, SCOPE, 300)).toBe(false);
  });
});
