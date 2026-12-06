// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, safeFileName } from "../src/r2";
import { ROLE } from "../src/workspace/permissions";
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";

type TUpload = { key: string; url: string; method: string; headers: Record<string, string> };

describe("signed R2 URLs", () => {
  it("gives members a short-lived upload URL bound to the workspace, size and type", async () => {
    const admin = await signup("files");
    const workspace = await createWorkspace(admin);
    const { status, body } = await callJson<TUpload>(`/api/workspaces/${workspace.slug}/files/upload-url`, {
      token: admin.token,
      body: { fileName: "Quarterly report.pdf", contentType: "application/pdf", size: 1234 },
    });
    expect(status).toBe(200);
    expect(body.key).toMatch(new RegExp(`^ws/${workspace.id}/[0-9a-f-]{36}/Quarterly-report\\.pdf$`));
    const url = new URL(body.url);
    expect(url.host).toBe("test-account.r2.cloudflarestorage.com");
    expect(url.pathname).toBe(`/incursion-files-dev/${body.key}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(body).toMatchObject({ method: "PUT", headers: { "content-type": "application/pdf" } });
  });

  it("refuses guests, outsiders and bad sizes", async () => {
    const admin = await signup("files-admin");
    const guest = await signup("files-guest");
    const outsider = await signup("files-outsider");
    const workspace = await createWorkspace(admin);
    await addMember(workspace.slug, admin, guest, ROLE.GUEST);
    const path = `/api/workspaces/${workspace.slug}/files/upload-url`;
    const file = { fileName: "a.txt", contentType: "text/plain", size: 10 };
    expect((await call(path, { token: guest.token, body: file })).status).toBe(403);
    expect((await call(path, { token: outsider.token, body: file })).status).toBe(403);
    expect((await call(path, { token: admin.token, body: { ...file, size: 0 } })).status).toBe(400);
    expect((await call(path, { token: admin.token, body: { ...file, size: MAX_UPLOAD_BYTES + 1 } })).status).toBe(400);
  });

  it("signs downloads only for keys inside the member's workspace", async () => {
    const admin = await signup("dl");
    const guest = await signup("dl-guest");
    const outsider = await signup("dl-outsider");
    const workspace = await createWorkspace(admin);
    await addMember(workspace.slug, admin, guest, ROLE.GUEST);
    const upload = await callJson<TUpload>(`/api/workspaces/${workspace.slug}/files/upload-url`, {
      token: admin.token,
      body: { fileName: "a.txt", size: 10 },
    });
    const download = (token: string, key: string) =>
      callJson<{ url: string }>(`/api/workspaces/${workspace.slug}/files/download-url?key=${encodeURIComponent(key)}`, {
        token,
      });
    const ok = await download(guest.token, upload.body.key);
    expect(ok.status).toBe(200);
    expect(new URL(ok.body.url).searchParams.get("X-Amz-Expires")).toBe("3600");
    expect((await download(outsider.token, upload.body.key)).status).toBe(403);
    expect((await download(admin.token, "ws/another-workspace/x/a.txt")).status).toBe(404);
    expect((await download(admin.token, `ws/${workspace.id}/../other/a.txt`)).status).toBe(404);
  });

  it("sanitises file names", () => {
    expect(safeFileName("../../etc/passwd")).toBe("etc-passwd");
    expect(safeFileName("résumé final.docx")).toBe("re-sume-final.docx");
    expect(safeFileName("")).toBe("file");
    expect(safeFileName(42)).toBe("file");
  });
});
