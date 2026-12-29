// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { HttpError, json, readJson } from "../http";
import { isId } from "../workspace/sync/validate";
import { authenticate, requireWorkspaceAdmin, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Workspace labels

route("GET", "/api/workspaces/:slug/labels/everywhere", async (request, env, params) => {
  const { user, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json(unwrap(await stub.workspaceLabels(user.id)));
});

route("POST", "/api/workspaces/:slug/labels/everywhere", async (request, env, params) => {
  const { user, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.addLabelEverywhere(user.id, input)));
});

// Insights

route("GET", "/api/workspaces/:slug/insights", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const project = new URL(request.url).searchParams.get("project");
  if (project && !isId(project)) throw new HttpError(404, "not_found");
  return json(unwrap(await stub.insights(user.id, project || null)));
});
