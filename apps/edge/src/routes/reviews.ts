// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { HttpError, json, readJson } from "../http";
import { isId } from "../workspace/sync/validate";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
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

/** The reader's own account name on a code host: { provider, username }; an empty name removes it. */
route("PUT", "/api/workspaces/:slug/code-username", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.setCodeUsername(user.id, await readJson<Record<string, unknown>>(request)));
  return new Response(null, { status: 204 });
});
