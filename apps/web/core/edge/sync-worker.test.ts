/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable no-await-in-loop -- only one workspace is open at a time */

// The sync worker with SQLite's real OPFS pool, on a stand-in for the browser's file storage.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { beforeAll, expect, it, vi } from "vitest";

const disk = { full: false };

class FakeFile {
  readonly kind = "file";
  private data = new Uint8Array(0);
  createSyncAccessHandle() {
    return Promise.resolve({
      read: (into: Uint8Array, { at }: { at: number }) => {
        const part = this.data.subarray(at, at + into.byteLength);
        new Uint8Array(into.buffer, into.byteOffset, into.byteLength).set(part);
        return part.byteLength;
      },
      write: (from: Uint8Array, { at }: { at: number }) => {
        if (disk.full) throw new Error("QuotaExceededError");
        if (at + from.byteLength > this.data.byteLength) this.resize(at + from.byteLength);
        this.data.set(new Uint8Array(from.buffer, from.byteOffset, from.byteLength), at);
        return from.byteLength;
      },
      truncate: (size: number) => this.resize(size),
      getSize: () => this.data.byteLength,
      flush: () => undefined,
      close: () => undefined,
    });
  }
  private resize(size: number) {
    const next = new Uint8Array(size);
    next.set(this.data.subarray(0, size));
    this.data = next;
  }
}

class FakeDirectory {
  readonly kind = "directory";
  private readonly entries = new Map<string, FakeFile | FakeDirectory>();
  getDirectoryHandle(name: string) {
    return Promise.resolve(this.entry(name, () => new FakeDirectory()));
  }
  getFileHandle(name: string) {
    return Promise.resolve(this.entry(name, () => new FakeFile()));
  }
  removeEntry(name: string) {
    this.entries.delete(name);
    return Promise.resolve();
  }
  async *[Symbol.asyncIterator]() {
    yield* this.entries;
  }
  private entry(name: string, create: () => FakeFile | FakeDirectory) {
    const found = this.entries.get(name) ?? create();
    this.entries.set(name, found);
    return found;
  }
}

// The package's Node build leaves the OPFS pool out, so load the browser one.
vi.mock("@sqlite.org/sqlite-wasm", () => ({
  default: async () => {
    const wasm = createRequire(import.meta.url).resolve("@sqlite.org/sqlite-wasm/sqlite3.wasm");
    const { default: init } = await import(/* @vite-ignore */ new URL("index.mjs", pathToFileURL(wasm)).href);
    const sqlite3 = await init({ wasmBinary: readFileSync(wasm) });
    const root = new FakeDirectory();
    vi.stubGlobal("FileSystemHandle", FakeFile);
    vi.stubGlobal("FileSystemDirectoryHandle", FakeDirectory);
    vi.stubGlobal("FileSystemFileHandle", FakeFile);
    vi.stubGlobal("navigator", { storage: { getDirectory: () => Promise.resolve(root) } });
    return sqlite3;
  },
}));

type TReply = { id?: number; result?: unknown; error?: string };
const replies = new Map<number, (reply: TReply) => void>();
let deliver: (message: { data: unknown }) => void;
let nextId = 0;

const call = (slug: string, method: string, ...args: unknown[]) =>
  new Promise<unknown>((resolve, reject) => {
    const id = ++nextId;
    replies.set(id, ({ result, error }) => (error === undefined ? resolve(result) : reject(new Error(error))));
    deliver({ data: { id, slug, method, args } });
  });

const addProject = (slug: string) =>
  call(slug, "mutate", "project", "create", `p-${slug}`, { name: slug, identifier: "P" });
const projects = (slug: string) => call(slug, "query", "SELECT name FROM projects", []);

beforeAll(async () => {
  vi.stubGlobal("self", {
    location: { origin: "http://localhost" },
    addEventListener: (_type: string, listener: typeof deliver) => (deliver = listener),
    postMessage: (reply: TReply) => replies.get(reply.id ?? 0)?.(reply),
  });
  // Never connects: every edit stays unsent.
  vi.stubGlobal(
    "WebSocket",
    class {
      addEventListener() {}
      close() {}
    }
  );
  await import("./sync.worker");
});

const slugs = Array.from({ length: 10 }, (_, i) => `workspace-${i}`);

it("keeps ten workspaces in one browser, each with its unsent edits", async () => {
  for (const slug of slugs) {
    await call(slug, "open", "user");
    await addProject(slug);
  }
  for (const slug of slugs) {
    await call(slug, "open", "user");
    expect(await projects(slug)).toEqual([{ name: slug }]);
  }
});

it("keeps saving, in memory, when the disk fills up while a workspace is open", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await call("filling", "open", "user");
  await addProject("filling");
  disk.full = true;
  await call("filling", "mutate", "project", "create", "p-second", { name: "second", identifier: "S" });
  disk.full = false;
  expect(await projects("filling")).toEqual([{ name: "filling" }, { name: "second" }]);
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});

it("opens a workspace in memory when the browser cannot store it", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  disk.full = true;
  await call("unstored", "open", "user");
  await addProject("unstored");
  expect(await projects("unstored")).toEqual([{ name: "unstored" }]);
  expect(warn).toHaveBeenCalled();
});
