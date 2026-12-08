// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Project settings > Email me a full export (workspace-do.ts exportProject, index.ts /exports/*).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { call } from "./helpers";
import { setupProject } from "./sync-helpers";

type TExport = { kind: string; id: string; tables: Record<string, { columns: string[]; rows: unknown[][] }> };

describe("emailed project export", () => {
  it("emails project admins a link to every row of the project, and nothing private", async () => {
    const p = await setupProject();
    await p.createItem(p.member, { name: "Exported item" });
    const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/export`;
    expect((await call(path, { method: "POST", token: p.member2.token })).status).toBe(403);

    expect((await call(path, { method: "POST", token: p.admin.token })).status).toBe(202);
    const mail = (await authStub(env).capturedMail(p.admin.email)).at(-1)!;
    const link = /https?:\/\/\S+\/exports\/\S+/.exec(mail.body)?.[0];
    expect(link).toBeDefined();

    const download = await call(new URL(link!).pathname, { origin: null });
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain("attachment");
    // Stored gzipped; sent with content-encoding gzip, so the receiver (a browser) gets plain JSON.
    expect(download.headers.get("content-encoding")).toBe("gzip");
    const text = await download.text();
    const data = JSON.parse(text) as TExport;
    expect(data).toMatchObject({ kind: "project", id: p.projectId });
    expect(text).toContain("Exported item");
    const items = data.tables.work_items!;
    const projectColumn = items.columns.indexOf("project_id");
    expect(items.rows.every((row) => row[projectColumn] === p.projectId)).toBe(true);
    for (const table of ["oplog", "notifications", "favorites", "integration_secrets", "workspace"])
      expect(data.tables[table]).toBeUndefined();

    // One every ten minutes, and made-up links go nowhere.
    expect((await call(path, { method: "POST", token: p.admin.token })).status).toBe(429);
    expect((await call(`/api/exports/${p.workspace.id}/${"0".repeat(32)}`)).status).toBe(404);
  });
});
