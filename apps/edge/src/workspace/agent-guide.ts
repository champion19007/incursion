// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What a team tells the AI agent once instead of in every chat. Instructions, written by admins, go with
// every chat in the workspace (agent/run.ts). A skill is a saved message: a person picks it, sees it in
// the message box, and sends it as their own. Who may do what is checked by the workspace object.

import { fail, ok, type TResult } from "../sql";

export const MAX_INSTRUCTIONS = 8000;
export const MAX_SKILLS = 100;
const MAX_NAME = 80;
const MAX_PROMPT = 8000;

export type TAgentSkill = { id: string; name: string; prompt: string; created_by: string };

export const readGuide = (sql: SqlStorage) => ({
  instructions: sql.exec<{ text: string }>("SELECT agent_instructions AS text FROM workspace").toArray()[0]?.text ?? "",
  skills: sql
    .exec<TAgentSkill>("SELECT id, name, prompt, created_by FROM agent_skills ORDER BY name COLLATE NOCASE, id")
    .toArray(),
});

export const setInstructions = (sql: SqlStorage, value: unknown): TResult<null> => {
  if (typeof value !== "string") return fail(400, "instructions_required");
  const text = value.trim();
  if (text.length > MAX_INSTRUCTIONS) return fail(400, "instructions_too_long");
  sql.exec("UPDATE workspace SET agent_instructions = ?", text);
  return ok(null);
};

/** Adds a skill, or changes the one with this id. */
export const saveSkill = (
  sql: SqlStorage,
  userId: string,
  id: string | null,
  input: Record<string, unknown>
): TResult<{ id: string }> => {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
  if (!name || name.length > MAX_NAME) return fail(400, "invalid_name");
  if (!prompt || prompt.length > MAX_PROMPT) return fail(400, "invalid_prompt");
  const at = Math.floor(Date.now() / 1000);
  if (id) {
    sql.exec("UPDATE agent_skills SET name = ?, prompt = ?, updated_at = ? WHERE id = ?", name, prompt, at, id);
    return ok({ id });
  }
  if (sql.exec<{ n: number }>("SELECT count(*) AS n FROM agent_skills").one().n >= MAX_SKILLS)
    return fail(409, "too_many_skills");
  const added = crypto.randomUUID();
  sql.exec("INSERT INTO agent_skills VALUES (?, ?, ?, ?, ?)", added, name, prompt, userId, at);
  return ok({ id: added });
};
