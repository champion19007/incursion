// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { HttpError, json, readJson } from "../http";
import { isId } from "../workspace/sync/validate";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Work item templates

const TEMPLATES = "/api/workspaces/:slug/projects/:projectId/templates";

route("GET", TEMPLATES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json({ templates: unwrap(await stub.listTemplates(user.id, params.projectId)) });
});

route("POST", TEMPLATES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveTemplate(user.id, params.projectId, null, input)), { status: 201 });
});

route("PATCH", `${TEMPLATES}/:templateId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveTemplate(user.id, params.projectId, params.templateId ?? "", input)));
});

route("DELETE", `${TEMPLATES}/:templateId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  unwrap(await stub.deleteTemplate(user.id, params.projectId, params.templateId ?? ""));
  return new Response(null, { status: 204 });
});
