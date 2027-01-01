// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, readJson } from "../http";
import { inboundAddress } from "../inbound-email";
import { MAX_HOOK_BYTES } from "../workspace/hooks";
import { isId } from "../workspace/sync/validate";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Inbound webhooks

const INBOUND = "/api/workspaces/:slug/projects/:projectId/inbound";
/** Each of these has an address of its own, so replacing one tool's does not stop another's. */
const TOOLS = new Set(["zapier", "make", "n8n", "sentry", "pagerduty", "datadog"]);

/** The tool a request is about, '' for the address in project settings. */
const toolOf = (url: URL) => {
  const tool = url.searchParams.get("tool") ?? "";
  if (tool && !TOOLS.has(tool)) throw new HttpError(400, "unknown_tool");
  return tool;
};

route("GET", INBOUND, async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json({
    ...unwrap(await stub.inboundHook(user.id, params.projectId, toolOf(url))),
    takesEmail: Boolean(env.INBOUND_EMAIL_DOMAIN),
  });
});

route("POST", INBOUND, async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const { token } = unwrap(await stub.createInboundHook(user.id, params.projectId, toolOf(url)));
  const origin = new URL(env.APP_ORIGIN).origin;
  const email = env.INBOUND_EMAIL_DOMAIN && inboundAddress(env.INBOUND_EMAIL_DOMAIN, workspace.id, token);
  return json(
    { url: `${origin}/api/inbound/${workspace.id}/${params.projectId}/${token}`, email: email || null },
    { status: 201 }
  );
});

route("DELETE", INBOUND, async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  unwrap(await stub.deleteInboundHook(user.id, params.projectId, toolOf(url)));
  return new Response(null, { status: 204 });
});

/** The secret address itself: no sign-in, no Origin (called by Zapier, Make, Sentry, forms...). */
route("POST", "/api/inbound/:workspaceId/:projectId/:token", async (request, env, params) => {
  // Addresses made before email had 48 characters; they keep working.
  const isToken = /^(?:[0-9a-f]{28}|[0-9a-f]{48})$/.test(params.token ?? "");
  if (!isId(params.workspaceId) || !isId(params.projectId) || !isToken) {
    throw new HttpError(404, "not_found");
  }
  const input = await readJson<Record<string, unknown>>(request, MAX_HOOK_BYTES);
  if (!(await authStub(env).workspaceExists(params.workspaceId!))) throw new HttpError(404, "not_found");
  const result = unwrap(
    await workspaceStub(env, params.workspaceId!).receiveInbound(params.projectId!, params.token!, input)
  );
  return result ? json(result, { status: 201 }) : json({ ignored: true });
});
