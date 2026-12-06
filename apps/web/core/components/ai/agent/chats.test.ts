// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentErrorMessage, ANY_PROJECT, chatHistory, loadChats, saveChats, type TAgentTurn } from "./chats";

describe("Agent chats", () => {
  // Tests run in Node, which has no browser storage: a Map stands in for it.
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts with one empty chat, and loads chats saved before project scopes as 'any project'", () => {
    expect(loadChats("acme")).toMatchObject([{ title: "New chat", projectScopeId: ANY_PROJECT, turns: [] }]);
    localStorage.setItem(
      "qwertyqas-agent-chats:acme",
      JSON.stringify([{ id: "old", title: "Old", updatedAt: 1, turns: [] }])
    );
    expect(loadChats("acme")).toMatchObject([{ id: "old", projectScopeId: ANY_PROJECT }]);
  });

  it("saves without the loading flag, so a reload never shows a turn stuck on 'Thinking'", () => {
    const turn: TAgentTurn = { id: "t", prompt: "Hi", loading: true };
    saveChats("acme", [{ id: "c", title: "C", projectScopeId: ANY_PROJECT, updatedAt: 1, turns: [turn] }]);
    expect(loadChats("acme")[0]!.turns[0]!.loading).toBeUndefined();
  });

  it("sends finished turns as history and leaves out failed or unfinished ones", () => {
    const turns: TAgentTurn[] = [
      { id: "1", prompt: "Explain cycles", response: { mode: "refusal", summary: "", reply: "No." } },
      { id: "2", prompt: "Broken", error: "That didn't work." },
      { id: "3", prompt: "Waiting", loading: true },
    ];
    expect(chatHistory(turns)).toEqual([
      { role: "user", content: "Explain cycles" },
      { role: "assistant", content: "No." },
    ]);
  });

  it("explains failures in plain words", () => {
    expect(agentErrorMessage({ error: "ai_rate_limited" })).toMatch(/limit/);
    expect(agentErrorMessage({ error: "x", detail: "Project name is taken." })).toBe("Project name is taken.");
    expect(agentErrorMessage(undefined)).toMatch(/Try again/);
  });
});
