/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type {
  SyncClient,
  TEdit,
  TEntity,
  TOperation,
  TOpType,
  TRejection,
  TRow,
  TSyncStatus,
} from "@incursion/edge-sync";
import { rebuildSearchIndex, searchIndex, type TSearchHit, type TSearchKind } from "./search-index";

/** Events from a workspace's local copy. */
export type TLocalEvent =
  | { type: "change"; entities: TEntity[] }
  | { type: "reject"; rejection: TRejection }
  | { type: "status"; status: TSyncStatus };

/** What the server did with an edit, as far as this client knows within the wait. */
export type TOutcome = { state: "committed" } | { state: "rejected"; rejection: TRejection } | { state: "pending" };

/**
 * One workspace's synced copy, as the UI sees it: reads come from local SQLite, writes are
 * sync operations. Implemented in-process (tests, the worker itself) and by a worker proxy.
 */
export type TSearchOptions = { kinds?: TSearchKind[]; projectId?: string; limit?: number };

export interface ILocalCopy {
  /** Resolves once the copy holds data: it synced before, or it has just caught up. */
  ready(): Promise<void>;
  query(sql: string, bindings?: unknown[]): Promise<TRow[]>;
  mutate(entity: TEntity, type: TOpType, entityId: string, fields?: Record<string, unknown>): Promise<TOperation>;
  /** Makes many edits in one save, which is far faster than one by one. */
  mutateAll(edits: TEdit[]): Promise<TOperation[]>;
  /** Waits up to `timeoutMs` for the server to accept or refuse an edit. */
  outcome(opId: string, timeoutMs: number): Promise<TOutcome>;
  status(): Promise<TSyncStatus>;
  /** Full-text search over the copy (rebuilds the index first if the copy changed). */
  search(text: string, options?: TSearchOptions): Promise<TSearchHit[]>;
  subscribe(listener: (event: TLocalEvent) => void): () => void;
  close(): void;
}

const noop = () => undefined;

/**
 * Wraps a SyncClient: readiness, edit outcomes and an event stream. Pass the client's
 * onChange/onReject/onStatus callbacks through to `handle`.
 */
export class LocalCopy implements ILocalCopy {
  private readonly listeners = new Set<(event: TLocalEvent) => void>();
  private readonly rejected = new Map<string, TRejection>();
  private readonly waiters = new Set<() => void>();
  private isReady = false;
  /** The search index is out of date (data changed since it was built). */
  private searchStale = true;
  private readyWaiters: (() => void)[] = [];
  private client: SyncClient | undefined;

  attach(client: SyncClient) {
    this.client = client;
    if (client.lastSeq > 0) this.markReady();
  }

  private readonly searchEntities = new Set<TEntity>([
    "project",
    "work_item",
    "cycle",
    "module",
    "view",
    "page",
    "intake_item",
  ]);

  /** Feed the SyncClient's callbacks here. */
  handle(event: TLocalEvent) {
    if (event.type === "change" && event.entities.some((entity) => this.searchEntities.has(entity))) {
      this.searchStale = true;
    }
    if (event.type === "status" && event.status === "live") this.markReady();
    if (event.type === "reject") this.rejected.set(event.rejection.op.id, event.rejection);
    for (const wake of this.waiters) wake();
    for (const listener of this.listeners) listener(event);
  }

  ready(): Promise<void> {
    if (this.isReady) return Promise.resolve();
    return new Promise((resolve) => this.readyWaiters.push(resolve));
  }

  query(sql: string, bindings: unknown[] = []): Promise<TRow[]> {
    return Promise.resolve(this.requireClient().query(sql, ...bindings));
  }

  mutate(entity: TEntity, type: TOpType, entityId: string, fields: Record<string, unknown> = {}) {
    return Promise.resolve(this.requireClient().mutate(entity, type, entityId, fields));
  }

  mutateAll(edits: TEdit[]) {
    return Promise.resolve(this.requireClient().mutateAll(edits));
  }

  outcome(opId: string, timeoutMs: number): Promise<TOutcome> {
    const check = (): TOutcome | undefined => {
      const rejection = this.rejected.get(opId);
      if (rejection) return { state: "rejected", rejection };
      if (!this.requireClient().pending.some((op) => op.id === opId)) return { state: "committed" };
      return undefined;
    };
    const now = check();
    if (now) return Promise.resolve(now);
    let wake: () => void = noop;
    const decided = new Promise<TOutcome>((resolve) => {
      wake = () => {
        const result = check();
        if (result) resolve(result);
      };
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<TOutcome>((resolve) => {
      timer = setTimeout(() => resolve({ state: "pending" }), timeoutMs);
    });
    this.waiters.add(wake);
    return Promise.race([decided, timedOut]).finally(() => {
      clearTimeout(timer);
      this.waiters.delete(wake);
    });
  }

  status(): Promise<TSyncStatus> {
    return Promise.resolve(this.requireClient().connectionStatus);
  }

  search(text: string, options: TSearchOptions = {}): Promise<TSearchHit[]> {
    const client = this.requireClient();
    const run = (sql: string, ...bindings: unknown[]) => client.query(sql, ...bindings);
    if (this.searchStale) {
      rebuildSearchIndex(run);
      this.searchStale = false;
    }
    return Promise.resolve(searchIndex(run, text, options));
  }

  subscribe(listener: (event: TLocalEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close() {
    this.client?.stop();
    this.listeners.clear();
  }

  private markReady() {
    if (this.isReady) return;
    this.isReady = true;
    for (const resolve of this.readyWaiters.splice(0)) resolve();
  }

  private requireClient(): SyncClient {
    if (!this.client) throw new Error("local copy: not started");
    return this.client;
  }
}
