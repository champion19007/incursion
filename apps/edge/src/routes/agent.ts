// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { TEffort } from "../agent/providers";
import type { TAgentEvent } from "../agent/run";
import { authStub } from "../auth/stub";
import { HttpError, json, MAX_JSON_BYTES, normaliseSlug, readJson } from "../http";
import { authenticateSession } from "./caller";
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

/** One turn of a chat, as server-sent events (TAgentEvent). */
route("POST", "/api/workspaces/:slug/agent", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  if (Number(request.headers.get("content-length")) > MAX_CHAT_BYTES)
    throw new HttpError(413, "chat_too_long", "This chat has become too long. Start a new one.");
  const { findModel, PROVIDERS, providerError } = await import("../agent/providers");
  const { runAgent } = await import("../agent/run");
  const body = await readJson<Record<string, unknown>>(request);
  const found = findModel(body.model);
  if (!found) throw new HttpError(400, "unknown_model", "Choose another model.");
  if (!found.model.efforts.includes(body.effort as TEffort)) throw new HttpError(400, "invalid_effort");
  if (!Array.isArray(body.history)) throw new HttpError(400, "history_required");
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const message = text(body.message, 20_000);
  if (!message && body.history.length === 0) throw new HttpError(400, "message_required");
  const key = await authStub(env).aiKey(user.id, found.provider);
  if (!key) throw new HttpError(409, "ai_key_missing", `Add your ${PROVIDERS[found.provider].name} key first.`);

  const agentRequest = {
    provider: found.provider,
    key,
    model: found.model.id,
    effort: body.effort as TEffort,
    slug: normaliseSlug(params.slug),
    history: body.history,
    message,
    project: text(body.project, 200),
    decisions: (body.decisions ?? {}) as Record<string, unknown>,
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
        const known = providerError(error, PROVIDERS[found.provider].name);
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
