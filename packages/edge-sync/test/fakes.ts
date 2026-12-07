// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { fromSqliteWasm, type TOo1Database } from "../src/sqlite-wasm";
import type { TSocketLike } from "../src/client";
import type { TSqlLike } from "../src/apply";
import type { TCommittedOp, TEntity, TOpType } from "../src/types";

let sqlite3: Awaited<ReturnType<typeof sqlite3InitModule>> | undefined;

export const memoryDb = async (): Promise<TSqlLike> => {
  sqlite3 ??= await sqlite3InitModule();
  return fromSqliteWasm(new sqlite3.oo1.DB(":memory:") as unknown as TOo1Database);
};

type TListener = (event: { data?: unknown }) => void;

/** A scripted WebSocket: tests play the server. */
export class FakeSocket implements TSocketLike {
  readonly sent: Record<string, unknown>[] = [];
  closed = false;
  private readonly listeners = new Map<string, TListener[]>();

  addEventListener(type: string, listener: TListener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close", {});
  }

  open() {
    this.emit("open", {});
  }

  receive(message: unknown) {
    this.emit("message", { data: JSON.stringify(message) });
  }

  sentOps() {
    return this.sent.filter((m) => m.type === "ops").flatMap((m) => m.ops as { id: string }[]);
  }

  private emit(type: string, event: { data?: unknown }) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

let seq = 100;
export const committed = (
  entity: TEntity,
  type: TOpType,
  entityId: string,
  fields: Record<string, unknown>,
  overrides: Partial<TCommittedOp> = {}
): TCommittedOp => ({
  id: crypto.randomUUID(),
  clientId: "other-client-0001",
  type,
  entity,
  entityId,
  fields,
  ts: Date.now(),
  seq: ++seq,
  actorId: "user-other",
  serverTs: Date.now(),
  projectId: null,
  ...overrides,
});

const stamp = (by = "user-other") => ({ created_by: by, created_at: 1, updated_at: 1 });

/** Committed rows for a project with one default state, in storage form. */
export const projectFixture = (projectId: string, stateId: string) => [
  committed("project", "create", projectId, {
    name: "Alpha",
    identifier: "ALP",
    description: "",
    network: 2,
    guest_view_all_features: 0,
    ...stamp(),
  }),
  committed("state", "create", stateId, {
    project_id: projectId,
    name: "Backlog",
    color: "#a3a3a3",
    state_group: "backlog",
    sort_order: 65535,
    is_default: 1,
    ...stamp(),
  }),
];

export const workItemFields = (projectId: string, stateId: string, extra: Record<string, unknown> = {}) => ({
  project_id: projectId,
  sequence_id: 1,
  name: "Server item",
  description_html: "",
  state_id: stateId,
  priority: "none",
  assignee_ids: "[]",
  label_ids: "[]",
  parent_id: null,
  start_date: null,
  target_date: null,
  sort_order: 65535,
  ...stamp(),
  ...extra,
});
