// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { TEffort } from "../agent/providers";
import type { TAgentEvent } from "../agent/run";
import { authStub } from "../auth/stub";
import type { Env } from "../env";
import { HttpError, json, MAX_JSON_BYTES, normaliseSlug, readJson } from "../http";
import { authenticateSession, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

/** An AI chat's whole history, which the browser sends with each message. */
const MAX_CHAT_BYTES = MAX_JSON_BYTES;

// The AI agent, with the person's own key (agent/). For signed-in people only: an API token must not
// spend someone's AI credit. Its code is loaded when used: the AI companies' libraries are large, and
// every other request would wait for them when the Worker starts.

route("GET", "/api/users/me/ai-keys", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  const { KEY_HOLDERS } = await import("../agent/code");
  const hints = new Map((await authStub(env).listAiKeys(user.id)).map(({ provider, hint }) => [provider, hint]));
  return json(
    Object.entries(KEY_HOLDERS).map(([id, { name, keyUrl, models }]) => ({
      id,
      name,
      key_url: keyUrl,
      models,
      hint: hints.get(id) ?? null,
    }))
  );
});

route("PUT", "/api/users/me/ai-keys/:provider", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const [{ isKeyHolder, KEY_HOLDERS }, { providerError }] = await Promise.all([
    import("../agent/code"),
    import("../agent/providers"),
  ]);
  if (!isKeyHolder(params.provider)) throw new HttpError(404, "not_found");
  const { key: given } = await readJson<{ key?: unknown }>(request);
  const key = typeof given === "string" ? given.trim() : "";
  if (!/^[\x21-\x7e]{16,500}$/.test(key))
    throw new HttpError(400, "invalid_key", "That does not look like an API key.");
  if (!(await authStub(env).allowKeyCheck(user.id)))
    throw new HttpError(429, "rate_limited", "Too many tries. Wait an hour, then try again.");
  try {
    await KEY_HOLDERS[params.provider].check(key);
  } catch (error) {
    throw providerError(error, KEY_HOLDERS[params.provider].name) ?? error;
  }
  await authStub(env).setAiKey(user.id, params.provider, key);
  return new Response(null, { status: 204 });
});

route("DELETE", "/api/users/me/ai-keys/:provider", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  await authStub(env).deleteAiKey(user.id, params.provider!);
  return new Response(null, { status: 204 });
});

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** What a person said to the agent, the model they chose, and their key for it. */
const readPrompt = async (body: Record<string, unknown>, env: Env, userId: string) => {
  const { findModel, PROVIDERS } = await import("../agent/providers");
  const found = findModel(body.model);
  if (!found) throw new HttpError(400, "unknown_model", "Choose another model.");
  if (!found.model.efforts.includes(body.effort as TEffort)) throw new HttpError(400, "invalid_effort");
  const key = await authStub(env).aiKey(userId, found.provider);
  if (!key) throw new HttpError(409, "ai_key_missing", `Add your ${PROVIDERS[found.provider].name} key first.`);
  return {
    provider: found.provider,
    key,
    model: found.model.id,
    effort: body.effort as TEffort,
    message: text(body.message, 20_000),
    decisions: Object.fromEntries(
      Object.entries(body.decisions ?? {}).filter((one): one is [string, boolean] => typeof one[1] === "boolean")
    ),
  };
};

/** One turn of a chat, as server-sent events (TAgentEvent). */
route("POST", "/api/workspaces/:slug/agent", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  if (Number(request.headers.get("content-length")) > MAX_CHAT_BYTES)
    throw new HttpError(413, "chat_too_long", "This chat has become too long. Start a new one.");
  const { PROVIDERS, providerError } = await import("../agent/providers");
  const { runAgent } = await import("../agent/run");
  const body = await readJson<Record<string, unknown>>(request);
  if (!Array.isArray(body.history)) throw new HttpError(400, "history_required");
  const prompt = await readPrompt(body, env, user.id);
  if (!prompt.message && body.history.length === 0) throw new HttpError(400, "message_required");

  const { stub } = await resolveWorkspace(env, params.slug!);
  const project = text(body.project, 200);
  const agentRequest = {
    ...prompt,
    instructions: unwrap(await stub.agentGuide(user.id)).instructions,
    slug: normaliseSlug(params.slug),
    history: body.history,
    about: project && `Project: ${project}.`,
  };
  const stopped = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TAgentEvent) => {
        if (!stopped.signal.aborted) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      // Only a write shows that the person is gone. Without one, a stopped model thinks on, on their credit.
      const ping = setInterval(() => emit({ type: "ping" }), 3000);
      try {
        await runAgent({ env, user }, agentRequest, emit, stopped.signal);
      } catch (error) {
        const known = providerError(error, PROVIDERS[prompt.provider].name);
        if (!known && !stopped.signal.aborted) console.error(error);
        emit({
          type: "error",
          code: known?.code ?? "internal_error",
          message: known?.message ?? "Something went wrong on our side. Try again.",
        });
      } finally {
        clearInterval(ping);
      }
      if (!stopped.signal.aborted) controller.close();
    },
    // The person pressed Stop or left the page.
    cancel: () => stopped.abort(),
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform" },
  });
});

// What the team tells the agent (workspace/agent-guide.ts). For signed-in people only, like the agent itself.

route("GET", "/api/workspaces/:slug/agent-guide", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.agentGuide(user.id)));
});

route("PUT", "/api/workspaces/:slug/agent-guide", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const { instructions } = await readJson<{ instructions?: unknown }>(request);
  unwrap(await stub.setAgentInstructions(user.id, instructions));
  return new Response(null, { status: 204 });
});

route("POST", "/api/workspaces/:slug/agent-skills", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveAgentSkill(user.id, null, input)), { status: 201 });
});

route("PUT", "/api/workspaces/:slug/agent-skills/:skillId", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveAgentSkill(user.id, params.skillId!, input)));
});

route("DELETE", "/api/workspaces/:slug/agent-skills/:skillId", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteAgentSkill(user.id, params.skillId!));
  return new Response(null, { status: 204 });
});

// The agent on a work item. Its chat is kept, and it works on without the browser (workspace/agent-sessions.ts).

const ITEM_AGENT = "/api/workspaces/:slug/work-items/:itemId/agent";
/** What to tell the person about the refusals they can do something about. */
const REFUSALS: Record<string, string> = {
  agent_working: "The agent is still working here. Wait until it is done, or stop it.",
  agent_busy: "The agent is busy with other work in this workspace. Try again in a few minutes.",
  other_company:
    "This chat began with another company's model. Choose one of that company, or remove the agent and start again.",
  chat_too_long: "This chat has become too long. Remove the agent and start again.",
  nothing_to_approve: "This change no longer waits for an answer.",
};

route("GET", ITEM_AGENT, async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const { sessions, events } = unwrap(await stub.agentChat(user.id, params.itemId!));
  return json({ sessions, events: events.map((event) => JSON.parse(event) as unknown) });
});

route("POST", ITEM_AGENT, async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const prompt = await readPrompt(await readJson<Record<string, unknown>>(request, 256 * 1024), env, user.id);
  const result = await stub.promptAgent(params.itemId!, { user, slug: normaliseSlug(params.slug), ...prompt });
  if (!result.ok) throw new HttpError(result.status, result.code, REFUSALS[result.code]);
  return new Response(null, { status: 202 });
});

route("POST", `${ITEM_AGENT}/stop`, async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  await stub.stopAgent(user.id, params.itemId!);
  return new Response(null, { status: 204 });
});

route("DELETE", ITEM_AGENT, async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  await stub.removeAgent(user.id, params.itemId!);
  return new Response(null, { status: 204 });
});
