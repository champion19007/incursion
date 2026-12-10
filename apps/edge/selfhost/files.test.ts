// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { type CronDO, nextRun, withClientIp } from "./entry";
import { CHUNK_BYTES, type FilesDO, filesBucket, filesStub } from "./files";

const bucket = () => filesBucket((env as unknown as { FILES_STORE: DurableObjectNamespace<FilesDO> }).FILES_STORE);

describe("self-hosted file storage", () => {
  it("returns what was put, across several chunks, with its content type", async () => {
    const files = bucket();
    const bytes = new Uint8Array(CHUNK_BYTES * 2 + 5).map((_, i) => i % 251);
    await files.put("a/big.bin", bytes, { httpMetadata: { contentType: "application/x-test" } });
    const object = await files.get("a/big.bin");
    expect(object?.size).toBe(bytes.length);
    expect(object?.httpMetadata?.contentType).toBe("application/x-test");
    const back = new Uint8Array(await object!.arrayBuffer());
    // A plain loop: toEqual on 2 MB of bytes is far slower than the storage itself.
    expect(back.length === bytes.length && back.every((byte, i) => byte === bytes[i])).toBe(true);
    expect(await files.head("a/missing")).toBeNull();
  });

  it("replaces an object and reads JSON", async () => {
    const files = bucket();
    await files.put("a/doc.json", JSON.stringify({ v: 1 }));
    await files.put("a/doc.json", JSON.stringify({ v: 2 }));
    expect(await (await files.get("a/doc.json"))!.json()).toEqual({ v: 2 });
  });

  it("lists by prefix page by page, and deletes many at once", async () => {
    const files = bucket();
    await Promise.all(["p/1", "p/2", "p/3", "q/1"].map((name) => files.put(name, name)));
    const first = await files.list({ prefix: "p/", limit: 2 });
    expect(first.objects.map((o) => o.key)).toEqual(["p/1", "p/2"]);
    expect(first.truncated).toBe(true);
    const second = await files.list({ prefix: "p/", limit: 2, ...(first.truncated ? { cursor: first.cursor } : {}) });
    expect(second.objects.map((o) => o.key)).toEqual(["p/3"]);
    expect(second.truncated).toBe(false);

    await files.delete(["p/1", "p/3"]);
    expect((await files.list({ prefix: "p/" })).objects.map((o) => o.key)).toEqual(["p/2"]);
    expect(await files.get("p/1")).toBeNull();
  });

  it("deletes backups older than 14 days every hour, like the R2 lifecycle rule", async () => {
    const files = bucket();
    const old = ["backups/workspaces/w1/old.json", "backups/restore-tests/old.json", "backups/alerts/old.json"];
    const kept = ["backups/workspaces/w1/new.json", "uploads/old.bin"];
    await Promise.all([...old, ...kept].map((key) => files.put(key, key)));
    const store = (env as unknown as { FILES_STORE: DurableObjectNamespace<FilesDO> }).FILES_STORE;
    await runInDurableObject(filesStub(store), (_, state) => {
      state.storage.sql.exec(
        "UPDATE objects SET uploaded = ? WHERE key != ?",
        Date.now() - 15 * 24 * 60 * 60 * 1000,
        "backups/workspaces/w1/new.json"
      );
    });

    const crons = (env as unknown as { CRON: DurableObjectNamespace<CronDO> }).CRON;
    const cron = crons.get(crons.idFromName("cron"));
    await cron.start();
    expect(await runDurableObjectAlarm(cron)).toBe(true);

    const left = (await files.list()).objects.map((o) => o.key);
    expect(left.filter((key) => [...old, ...kept].includes(key)).toSorted()).toEqual(kept.toSorted());
    expect(await files.get(old[0]!)).toBeNull();
  });

  it("runs the hourly checks at minute 7, like the Cloudflare cron", () => {
    const at = (iso: string) => new Date(nextRun(Date.parse(iso))).toISOString();
    expect(at("2026-11-28T10:00:00Z")).toBe("2026-11-28T10:07:00.000Z");
    expect(at("2026-11-28T10:07:00Z")).toBe("2026-11-28T11:07:00.000Z");
    expect(at("2026-11-28T23:59:00Z")).toBe("2026-11-29T00:07:00.000Z");
  });
});

describe("client address", () => {
  it("comes from the proxy's header, never from a cf-connecting-ip the client sent", () => {
    const proxied = new Request("http://x/", {
      headers: { "x-real-ip": "203.0.113.7", "cf-connecting-ip": "1.1.1.1" },
    });
    expect(withClientIp(proxied).headers.get("cf-connecting-ip")).toBe("203.0.113.7");
    const forged = new Request("http://x/", { headers: { "cf-connecting-ip": "1.1.1.1" } });
    expect(withClientIp(forged).headers.get("cf-connecting-ip")).toBe("unknown");
    const custom = new Request("http://x/", { headers: { "x-forwarded-for": "198.51.100.2" } });
    expect(withClientIp(custom, "x-forwarded-for").headers.get("cf-connecting-ip")).toBe("198.51.100.2");
  });
});
