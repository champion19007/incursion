// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// R2 stays under its free amounts: uploads and backups ask the account object first, and a
// daily recount corrects the stored total from the bucket itself.

import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { recountR2 } from "../src/ops/scheduled";
import { readMeta, writeMeta } from "../src/ops/backup";
import { FREE_WORKSPACE_STORAGE_BYTES, R2_CEILINGS } from "../src/r2";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { ORIGIN } from "./helpers";
import { setupProject } from "./sync-helpers";

const upload = (slug: string, token: string, body: string) =>
  exports.default.fetch(
    new Request(`${ORIGIN}/api/workspaces/${slug}/files/upload?name=a.txt`, {
      method: "PUT",
      body,
      headers: {
        authorization: `Bearer ${token}`,
        origin: ORIGIN,
        "content-type": "text/plain",
        "content-length": String(body.length),
        "cf-connecting-ip": `test-${crypto.randomUUID()}`,
      },
    })
  );

const usage = () =>
  runInDurableObject(
    authStub(env),
    (_instance, state) =>
      state.storage.sql
        .exec<{ stored_bytes: number; month: string; writes: number }>("SELECT * FROM r2_usage")
        .toArray()[0]
  );

afterEach(async () => {
  await authStub(env).setR2StoredBytes(0);
});

describe("R2 free-plan ceilings", () => {
  it("counts each upload, and refuses uploads past the upload ceiling", async () => {
    const p = await setupProject();
    expect((await upload(p.workspace.slug, p.member.token, "hello")).status).toBe(201);
    expect(await usage()).toMatchObject({ stored_bytes: 5, writes: 1 });

    await authStub(env).setR2StoredBytes(R2_CEILINGS.upload.bytes - 3);
    const refused = await upload(p.workspace.slug, p.member.token, "hello");
    expect(refused.status).toBe(507);
    expect(await refused.json()).toMatchObject({ error: "storage_full" });
  });

  it("keeps backups running after uploads stop, up to the backup ceiling", async () => {
    const auth = authStub(env);
    await auth.setR2StoredBytes(R2_CEILINGS.upload.bytes);
    expect(await auth.reserveR2Write(1, "upload")).toBe(false);
    expect(await auth.reserveR2Write(1, "backup")).toBe(true);

    await auth.setR2StoredBytes(R2_CEILINGS.backup.bytes);
    expect(await auth.reserveR2Write(1, "backup")).toBe(false);
    const p = await setupProject();
    await expect(
      runInDurableObject(p.stub, (instance: WorkspaceDO) => instance.writeBackup("2030-08-01"))
    ).rejects.toThrow(/free-plan limit/);
  });

  it("limits writes per month, and starts counting again in a new month", async () => {
    const auth = authStub(env);
    await runInDurableObject(auth, (_instance, state) => {
      state.storage.sql.exec("UPDATE r2_usage SET month = '2030-01', writes = ?", R2_CEILINGS.upload.writesPerMonth);
    });
    expect(await auth.reserveR2Write(1, "upload", "2030-01")).toBe(false);
    expect(await auth.reserveR2Write(1, "upload", "2030-02")).toBe(true);
    expect(await usage()).toMatchObject({ month: "2030-02", writes: 1 });
  });

  it("recounts stored bytes from the bucket", async () => {
    await env.FILES.put(`recount/${crypto.randomUUID()}`, "1234567");
    await authStub(env).setR2StoredBytes(999_999);
    const { bytes } = await recountR2(env);
    expect(bytes).toBeGreaterThanOrEqual(7);
    expect((await usage())!.stored_bytes).toBe(bytes);
  });
});

const storedBytes = (stub: DurableObjectStub<WorkspaceDO>) =>
  runInDurableObject(stub, (_instance, state) => Number(readMeta(state.storage.sql, "stored_bytes") || 0));
const setStoredBytes = (stub: DurableObjectStub<WorkspaceDO>, bytes: number) =>
  runInDurableObject(stub, (_instance, state) => writeMeta(state.storage.sql, "stored_bytes", String(bytes)));

describe("free plan: storage per workspace", () => {
  it("counts each upload against the workspace and refuses past 500 MB", async () => {
    const p = await setupProject();
    expect((await upload(p.workspace.slug, p.member.token, "hello")).status).toBe(201);
    expect(await storedBytes(p.stub)).toBe(5);

    await setStoredBytes(p.stub, FREE_WORKSPACE_STORAGE_BYTES - 3);
    const refused = await upload(p.workspace.slug, p.member.token, "hello");
    expect(refused.status).toBe(507);
    expect(await refused.json()).toMatchObject({ error: "workspace_storage_full" });
    // Another workspace still has its own 500 MB.
    const other = await setupProject();
    expect((await upload(other.workspace.slug, other.member.token, "hello")).status).toBe(201);
  });

  it("sets the real total each day, so deleted files free up space", async () => {
    const p = await setupProject();
    await setStoredBytes(p.stub, FREE_WORKSPACE_STORAGE_BYTES);
    await runInDurableObject(p.stub, (instance: WorkspaceDO) => instance.cleanupOrphanAttachments());
    expect(await storedBytes(p.stub)).toBe(0);
    expect((await upload(p.workspace.slug, p.member.token, "hello")).status).toBe(201);
  });

  it("has no limit on a self-hosted server", async () => {
    const p = await setupProject();
    await setStoredBytes(p.stub, FREE_WORKSPACE_STORAGE_BYTES);
    const result = await runInDurableObject(p.stub, async (instance: WorkspaceDO) => {
      const instanceEnv = (instance as unknown as { env: { SELF_HOSTED?: string } }).env;
      instanceEnv.SELF_HOSTED = "1";
      try {
        return await instance.checkUpload(p.member.id, 10);
      } finally {
        delete instanceEnv.SELF_HOSTED;
      }
    });
    expect(result).toMatchObject({ ok: true });
  });
});
