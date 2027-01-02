// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { Env } from "../env";
import { HttpError, json, readJson } from "../http";
import { isId } from "../workspace/sync/validate";
import { authenticate, authenticateSession, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Reviews (workspace/reviews.ts): the connected repositories' pull requests

route("GET", "/api/workspaces/:slug/pull-requests", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.listPullRequests(user.id)));
});

route("GET", "/api/workspaces/:slug/pull-requests/:id", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  return json(unwrap(await stub.pullRequest(user.id, params.id)));
});

// Reviewing on GitHub, with the reader's own token (agent/pull-request.ts). For signed-in people only, as
// for the agent: an API token must not act as someone on GitHub.

const onGitHub = async (request: Request, env: Env, params: Record<string, string | undefined>) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  // Loaded when used, like the agent, whose code it shares.
  return { reader: { env, user, stub }, id: params.id, actions: await import("../agent/pull-request") };
};

route("GET", "/api/workspaces/:slug/pull-requests/:id/github", async (request, env, params) => {
  const { reader, id, actions } = await onGitHub(request, env, params);
  return json(await actions.readPullRequest(reader, id));
});

/** { verdict: approve | changes | comment, body, commit } */
route("POST", "/api/workspaces/:slug/pull-requests/:id/review", async (request, env, params) => {
  const { reader, id, actions } = await onGitHub(request, env, params);
  await actions.reviewPullRequest(reader, id, await readJson(request));
  return new Response(null, { status: 204 });
});

/** { method: squash | merge | rebase, commit } */
route("POST", "/api/workspaces/:slug/pull-requests/:id/merge", async (request, env, params) => {
  const { reader, id, actions } = await onGitHub(request, env, params);
  await actions.mergePullRequest(reader, id, await readJson(request));
  return new Response(null, { status: 204 });
});

/** The reader's own account name on a code host: { provider, username }; an empty name removes it. */
route("PUT", "/api/workspaces/:slug/code-username", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.setCodeUsername(user.id, await readJson<Record<string, unknown>>(request)));
  return new Response(null, { status: 204 });
});
