// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { HttpError, json, readJson } from "../http";
import { isId } from "../workspace/sync/validate";
import { requireWorkspaceAdmin, unwrap } from "./caller";
import { route } from "./router";

// Webhooks

// Settings > Webhooks (workspace/webhooks.ts), workspace admins only.
route("GET", "/api/workspaces/:slug/webhooks", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json({ webhooks: await stub.listWebhooks() });
});

route("POST", "/api/workspaces/:slug/webhooks", async (request, env, params) => {
  const { user, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const webhook = unwrap(await stub.createWebhook(user.id, await readJson<Record<string, unknown>>(request)));
  return json({ webhook }, { status: 201 });
});

route("PATCH", "/api/workspaces/:slug/webhooks/:id", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  return json({
    webhook: unwrap(await stub.updateWebhook(params.id, await readJson<Record<string, unknown>>(request))),
  });
});

route("DELETE", "/api/workspaces/:slug/webhooks/:id", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!isId(params.id) || !(await stub.deleteWebhook(params.id))) throw new HttpError(404, "not_found");
  return new Response(null, { status: 204 });
});

route("POST", "/api/workspaces/:slug/webhooks/:id/regenerate", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  return json({ webhook: unwrap(await stub.regenerateWebhookSecret(params.id)) });
});
