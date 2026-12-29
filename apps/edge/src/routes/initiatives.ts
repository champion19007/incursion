// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { json, readJson } from "../http";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Initiatives and roadmap

const INITIATIVES = "/api/workspaces/:slug/initiatives";

/** Initiatives and every module the caller can see (the roadmap draws both). */
route("GET", INITIATIVES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.listInitiatives(user.id)));
});

route("POST", INITIATIVES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveInitiative(user.id, null, input)), { status: 201 });
});

route("PATCH", `${INITIATIVES}/:initiativeId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveInitiative(user.id, params.initiativeId ?? "", input)));
});

route("GET", `${INITIATIVES}/:initiativeId/updates`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ updates: unwrap(await stub.initiativeUpdates(user.id, params.initiativeId ?? "")) });
});

route("POST", `${INITIATIVES}/:initiativeId/updates`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.postInitiativeUpdate(user.id, params.initiativeId ?? "", input)), { status: 201 });
});

route("POST", `${INITIATIVES}/:initiativeId/milestones`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveMilestone(user.id, params.initiativeId ?? "", null, input)), { status: 201 });
});

route("PATCH", `${INITIATIVES}/:initiativeId/milestones/:milestoneId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveMilestone(user.id, params.initiativeId ?? "", params.milestoneId ?? "", input)));
});

route("DELETE", `${INITIATIVES}/:initiativeId/milestones/:milestoneId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteMilestone(user.id, params.initiativeId ?? "", params.milestoneId ?? ""));
  return new Response(null, { status: 204 });
});

route("DELETE", `${INITIATIVES}/:initiativeId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteInitiative(user.id, params.initiativeId ?? ""));
  return new Response(null, { status: 204 });
});
