// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// The AI assistant route and its free-allowance caps (index.ts, auth-do.ts allowAiCall).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { callJson, createWorkspace, signup } from "./helpers";

describe("AI assistant", () => {
  it("answers workspace members only, needs a prompt, and says so when AI is not set up", async () => {
    const ana = await signup("ana");
    const outsider = await signup("outsider");
    const workspace = await createWorkspace(ana);
    const path = `/api/workspaces/${workspace.slug}/ai`;
    expect((await callJson(path, { token: outsider.token, body: { prompt: "hi" } })).status).toBe(403);
    expect(await callJson(path, { token: ana.token, body: { prompt: "  " } })).toMatchObject({
      status: 400,
      body: { error: "prompt_required" },
    });
    // Tests have no Workers AI binding.
    expect(await callJson(path, { token: ana.token, body: { prompt: "Write a summary" } })).toMatchObject({
      status: 503,
      body: { error: "ai_unavailable" },
    });
  });

  it("allows 20 requests an hour per person, so one person cannot use up the day", async () => {
    const auth = authStub(env);
    const person = crypto.randomUUID();
    const results = [];
    for (let n = 0; n < 21; n += 1)
      // oxlint-disable-next-line no-await-in-loop -- the count is the point
      results.push(await auth.allowAiCall(person));
    expect(results.filter(Boolean)).toHaveLength(20);
    expect(results.at(-1)).toBe(false);
    // Someone else still has their own allowance.
    expect(await auth.allowAiCall(crypto.randomUUID())).toBe(true);
  });
});
