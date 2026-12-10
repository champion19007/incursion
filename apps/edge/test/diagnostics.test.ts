// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// GET /api/admin/diagnostics: what an instance admin pastes into a bug report.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import capnp from "../selfhost/workerd.capnp?raw";
import wrangler from "../wrangler.jsonc?raw";
import { authStub } from "../src/auth/stub";
import { COMPATIBILITY_DATE, MAX_RECENT_ERRORS, redact, redactPath } from "../src/ops/diagnostics";
import { callJson, signup, type TTestUser } from "./helpers";

const makeInstanceAdmin = (user: TTestUser) =>
  runInDurableObject(authStub(env), (_instance, state) => {
    state.storage.sql.exec("UPDATE users SET is_instance_admin = 1 WHERE id = ?", user.id);
  });

describe("redaction", () => {
  it("takes out emails, IDs and tokens", () => {
    const text = redact(
      "TypeError: no user ada@example.com for 0b6f6a1e-6c1f-4c4f-9b1a-2f3c4d5e6f70 with token qq_abcdefghijklmnopqrstuvwxyz012345"
    );
    expect(text).toBe("TypeError: no user <email> for <id> with token <token>");
  });

  it("takes the workspace out of a path", () => {
    expect(redactPath("/api/workspaces/acme-co/items/0b6f6a1e-6c1f-4c4f-9b1a-2f3c4d5e6f70")).toBe(
      "/api/workspaces/:slug/items/<id>"
    );
  });

  it("shortens long messages", () => {
    expect(redact("x ".repeat(400)).length).toBe(300);
  });
});

describe("diagnostics", () => {
  it("states the same runtime date as both configurations", () => {
    expect(wrangler).toContain(`"compatibility_date": "${COMPATIBILITY_DATE}"`);
    expect(capnp).toContain(`compatibilityDate = "${COMPATIBILITY_DATE}"`);
  });

  it("is for instance admins only", async () => {
    const user = await signup("not-admin");
    expect((await callJson("/api/admin/diagnostics", { token: user.token })).status).toBe(403);
  });

  it("reports versions, which settings exist (not their values) and recent errors", async () => {
    const admin = await signup("diag-admin");
    await makeInstanceAdmin(admin);
    await authStub(env).recordError({ path: "/api/workspaces/:slug/items", message: "Error: boom" });

    const { status, body } = await callJson<Record<string, unknown>>("/api/admin/diagnostics", { token: admin.token });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      compatibilityDate: COMPATIBILITY_DATE,
      syncProtocol: expect.any(Number),
      clientSchema: expect.any(Number),
      workspaceSchema: expect.any(Number),
      configured: { rsaSigningKey: expect.any(Boolean) },
    });
    expect(body.errorsLastDay).toBeGreaterThanOrEqual(1);
    expect((body.recentErrors as { message: string }[])[0]).toMatchObject({ message: "Error: boom" });
    // Presence only: no secret value appears anywhere in the report.
    const text = JSON.stringify(body);
    for (const secret of [env.SESSION_SECRET, env.RSA_SIGNING_KEY].filter(Boolean)) {
      expect(text).not.toContain(secret);
    }
  });

  it("keeps only the newest errors", async () => {
    const auth = authStub(env);
    for (let i = 0; i <= MAX_RECENT_ERRORS; i++) {
      // oxlint-disable-next-line no-await-in-loop -- in order, so the oldest is dropped
      await auth.recordError({ path: "/api/x", message: `Error: ${i}` });
    }
    const kept = await runInDurableObject(auth, (_instance, state) =>
      state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM recent_errors").one()
    );
    expect(kept.n).toBe(MAX_RECENT_ERRORS);
  });
});
