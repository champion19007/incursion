// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Operations (instance admins)
// Backups, restores and alert tests for the runbook (docs/operations.md). Scripts call these
// with the session token from /api/auth/login as a bearer token.

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, readBody, readJson } from "../http";
import { defaultDeps, sendAlert } from "../ops/alerts";
import { authBackupKey, workspaceBackupKey } from "../ops/backup";
import { runRestoreTest } from "../ops/restore-test";
import { MAX_HOOK_BYTES, sha256Hex, verifiedProviders, webhookSecret } from "../workspace/hooks";
import { isId } from "../workspace/sync/validate";
import { authenticateSession, requireInstanceAdmin, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

const backupDay = async (request: Request) => {
  const { date } = await readJson<{ date?: unknown }>(request);
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "date_required");
  return date;
};

// Provider connections

/**
 * The signing secret of a connection, for the person who made it. It is derived, not stored
 * (workspace/hooks.ts), so there is nothing to leak from the database or a backup.
 */
route("GET", "/api/workspaces/:slug/agile-hooks/:integrationId/secret", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.integrationId)) throw new HttpError(404, "not_found");
  if ((await stub.hookOwner(params.integrationId)) !== user.id) throw new HttpError(404, "not_found");
  return json({ secret: await webhookSecret(env.SESSION_SECRET, workspace.id, params.integrationId) });
});

/** Stores a Slack connection's incoming-webhook address (workspace/slack.ts), for whoever made it. */
route("PUT", "/api/workspaces/:slug/agile-hooks/:integrationId/slack-url", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.integrationId)) throw new HttpError(404, "not_found");
  const { url } = await readJson<{ url?: unknown }>(request);
  unwrap(await stub.setSlackWebhook(user.id, params.integrationId, typeof url === "string" ? url : ""));
  return new Response(null, { status: 204 });
});

/**
 * Receives a GitHub, GitLab or Bitbucket webhook. There is no session: the request is trusted
 * only if it carries the connection's signature, which is checked here, before the workspace's
 * Durable Object is woken. A forged request therefore costs one HMAC and touches no data.
 */
// A trailing slash is accepted too: the address is pasted into the provider by hand.
route("POST", "/api/agile-hooks/:workspaceId/:integrationId{/}?", async (request, env, params) => {
  const { workspaceId, integrationId } = params;
  if (!isId(workspaceId) || !isId(integrationId)) throw new HttpError(404, "not_found");
  const body = await readBody(request, MAX_HOOK_BYTES);
  const secret = await webhookSecret(env.SESSION_SECRET, workspaceId, integrationId);
  const verified = await verifiedProviders(secret, request.headers, body);
  if (verified.length === 0) throw new HttpError(403, "invalid_webhook_signature");
  const result = await workspaceStub(env, workspaceId).receiveHook({
    integrationId,
    verified,
    event:
      request.headers.get("x-github-event") ??
      request.headers.get("x-gogs-event") ??
      request.headers.get("x-event-key") ??
      "",
    body: new TextDecoder().decode(body),
    eventKey: await sha256Hex(body),
  });
  return new Response(result.body, {
    status: result.status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
});

route("POST", "/api/admin/workspaces/:slug/backup", async (request, env, params) => {
  await requireInstanceAdmin(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.writeBackup()));
});

route("GET", "/api/admin/workspaces/:slug/backups", async (request, env, params) => {
  await requireInstanceAdmin(request, env);
  const { workspace } = await resolveWorkspace(env, params.slug!);
  const listed = await env.FILES.list({ prefix: `backups/workspaces/${workspace.id}/` });
  const backups = listed.objects
    .map((o) => ({ date: o.key.split("/").at(-1)!.replace(".json.gz", ""), bytes: o.size, uploaded: o.uploaded }))
    .toSorted((a, b) => b.date.localeCompare(a.date));
  return json({ workspaceId: workspace.id, backups });
});

route("POST", "/api/admin/workspaces/:slug/restore", async (request, env, params) => {
  await requireInstanceAdmin(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const key = workspaceBackupKey(workspace.id, await backupDay(request));
  return json({ key, ...unwrap(await stub.restoreBackup(key, "replace")) });
});

route("POST", "/api/admin/auth/backup", async (request, env) => {
  await requireInstanceAdmin(request, env);
  return json(await authStub(env).writeBackup());
});

route("POST", "/api/admin/auth/restore", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const key = authBackupKey(await backupDay(request));
  return json({ key, ...unwrap(await authStub(env).restoreBackup(key)) });
});

route("POST", "/api/admin/restore-test", async (request, env) => {
  await requireInstanceAdmin(request, env);
  return json(await runRestoreTest(env, defaultDeps()));
});

route("POST", "/api/admin/alerts/test", async (request, env) => {
  const user = await requireInstanceAdmin(request, env);
  const result = await sendAlert(
    env,
    `test-${Date.now()}`,
    "Test alert",
    `A test alert requested by ${user.email}. Alerts reach this address.`,
    defaultDeps()
  );
  return json({ result });
});
