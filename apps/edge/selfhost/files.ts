// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// File storage for self-hosting: the part of the R2 API the Worker uses (put, get, head, delete,
// list), kept in a Durable Object's SQLite database on the data volume. Bytes are split into 1 MB
// chunks (SQLite blobs in a Durable Object cap near 2 MB) and move one chunk per RPC call, so a
// large backup never has to fit in a single message.

import { DurableObject } from "cloudflare:workers";

export const CHUNK_BYTES = 1024 * 1024;
const LIST_LIMIT = 1000;
const STAGING = "\u0000staging/";

type TMeta = { key: string; size: number; contentType: string | null; uploaded: number };

export class FilesDO extends DurableObject<unknown> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS objects (key TEXT PRIMARY KEY, size INTEGER NOT NULL, content_type TEXT, uploaded INTEGER NOT NULL)"
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS chunks (key TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (key, n))"
    );
  }

  /** Stores one chunk of an upload that is not visible yet. */
  stage(uploadId: string, n: number, data: ArrayBuffer) {
    this.sql.exec("INSERT OR REPLACE INTO chunks (key, n, data) VALUES (?, ?, ?)", STAGING + uploadId, n, data);
  }

  /** Makes a staged upload the object at `key`, replacing any earlier one, in one transaction. */
  commit(uploadId: string, key: string, size: number, contentType: string | null): TMeta {
    const meta = { key, size, contentType, uploaded: Date.now() };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM chunks WHERE key = ?", key);
      this.sql.exec("UPDATE chunks SET key = ? WHERE key = ?", key, STAGING + uploadId);
      this.sql.exec(
        "INSERT OR REPLACE INTO objects (key, size, content_type, uploaded) VALUES (?, ?, ?, ?)",
        key,
        size,
        contentType,
        meta.uploaded
      );
    });
    return meta;
  }

  head(key: string): TMeta | null {
    const row = this.sql
      .exec<{ size: number; content_type: string | null; uploaded: number }>(
        "SELECT size, content_type, uploaded FROM objects WHERE key = ?",
        key
      )
      .toArray()[0];
    return row ? { key, size: row.size, contentType: row.content_type, uploaded: row.uploaded } : null;
  }

  chunk(key: string, n: number): ArrayBuffer | null {
    return (
      this.sql.exec<{ data: ArrayBuffer }>("SELECT data FROM chunks WHERE key = ? AND n = ?", key, n).toArray()[0]
        ?.data ?? null
    );
  }

  delete(keys: string[]) {
    this.ctx.storage.transactionSync(() => {
      for (const key of keys) {
        this.sql.exec("DELETE FROM chunks WHERE key = ?", key);
        this.sql.exec("DELETE FROM objects WHERE key = ?", key);
      }
    });
  }

  /** Deletes the objects under `prefix` uploaded before `before`: what an R2 lifecycle rule does. */
  expire(prefix: string, before: number) {
    const match = "substr(key, 1, ?) = ? AND uploaded < ?";
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        `DELETE FROM chunks WHERE key IN (SELECT key FROM objects WHERE ${match})`,
        prefix.length,
        prefix,
        before
      );
      this.sql.exec(`DELETE FROM objects WHERE ${match}`, prefix.length, prefix, before);
    });
  }

  /** Keys in order; the cursor is the last key of the previous page. */
  list(prefix: string, cursor: string | undefined, limit: number) {
    const rows = this.sql
      .exec<{ key: string; size: number; content_type: string | null; uploaded: number }>(
        "SELECT key, size, content_type, uploaded FROM objects WHERE substr(key, 1, ?) = ? AND key > ? ORDER BY key LIMIT ?",
        prefix.length,
        prefix,
        cursor ?? "",
        limit + 1
      )
      .toArray();
    const page = rows
      .slice(0, limit)
      .map((row): TMeta => ({ key: row.key, size: row.size, contentType: row.content_type, uploaded: row.uploaded }));
    const truncated = rows.length > limit;
    return { objects: page, truncated, cursor: truncated ? page.at(-1)!.key : undefined };
  }
}

type TFilesStub = DurableObjectStub<FilesDO>;

/** The one FilesDO that holds every file. */
export const filesStub = (namespace: DurableObjectNamespace<FilesDO>): TFilesStub =>
  namespace.get(namespace.idFromName("files"));

const r2Object = (meta: TMeta) => ({
  key: meta.key,
  size: meta.size,
  uploaded: new Date(meta.uploaded),
  httpMetadata: meta.contentType ? { contentType: meta.contentType } : {},
  customMetadata: {},
  writeHttpMetadata(headers: Headers) {
    if (meta.contentType) headers.set("content-type", meta.contentType);
  },
});

const objectBody = (stub: TFilesStub, meta: TMeta) => {
  let n = 0;
  const chunks = Math.ceil(meta.size / CHUNK_BYTES);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (n >= chunks) return controller.close();
      const data = (await stub.chunk(meta.key, n++)) as ArrayBuffer | null;
      if (!data) return controller.error(new Error(`missing chunk ${n - 1} of ${meta.key}`));
      controller.enqueue(new Uint8Array(data));
    },
  });
  const bytes = () => new Response(body).arrayBuffer();
  return {
    ...r2Object(meta),
    body,
    arrayBuffer: bytes,
    text: async () => new TextDecoder().decode(await bytes()),
    json: async <T>() => JSON.parse(new TextDecoder().decode(await bytes())) as T,
  };
};

/**
 * An R2-shaped bucket over the FilesDO. Only the calls the Worker makes are here.
 * ponytail: one Durable Object holds every file, so writes queue behind each other; fine for one
 * team's server, split by key prefix if uploads ever contend.
 */
export const filesBucket = (namespace: DurableObjectNamespace<FilesDO>): R2Bucket => {
  // A stub belongs to the request that made it (workerd refuses I/O across requests), and this
  // bucket lives for the whole isolate, so each call gets its own.
  const files = () => filesStub(namespace);
  const bucket = {
    async put(key: string, value: unknown, options?: R2PutOptions) {
      const data = await new Response(value as BodyInit | null).arrayBuffer();
      const uploadId = crypto.randomUUID();
      const stub = files();
      for (let offset = 0, n = 0; offset < data.byteLength || n === 0; offset += CHUNK_BYTES, n++) {
        // oxlint-disable-next-line no-await-in-loop -- one chunk per call keeps each RPC message small
        await stub.stage(uploadId, n, data.slice(offset, offset + CHUNK_BYTES));
      }
      const contentType =
        options?.httpMetadata instanceof Headers ? null : (options?.httpMetadata?.contentType ?? null);
      return r2Object((await stub.commit(uploadId, key, data.byteLength, contentType)) as TMeta);
    },
    async head(key: string) {
      const meta = (await files().head(key)) as TMeta | null;
      return meta ? r2Object(meta) : null;
    },
    async get(key: string) {
      const stub = files();
      const meta = (await stub.head(key)) as TMeta | null;
      return meta ? objectBody(stub, meta) : null;
    },
    async delete(keys: string | string[]) {
      await files().delete(Array.isArray(keys) ? keys : [keys]);
    },
    async list(options?: R2ListOptions) {
      const page = (await files().list(options?.prefix ?? "", options?.cursor, options?.limit ?? LIST_LIMIT)) as {
        objects: TMeta[];
        truncated: boolean;
        cursor?: string;
      };
      return { ...page, objects: page.objects.map(r2Object), delimitedPrefixes: [] };
    },
  };
  return bucket as unknown as R2Bucket;
};
