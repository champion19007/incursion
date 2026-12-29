// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { vapidKeys } from "../auth/push";
import { authStub } from "../auth/stub";
import { HttpError, json, readJson } from "../http";
import { authenticateSession, unwrap } from "./caller";
import { route } from "./router";

// Push notifications in the browser this session is in (auth/push.ts)

const PUSH = "/api/users/me/push";

/** publicKey: what the browser subscribes with; null when this server has no push keys. */
route("GET", PUSH, async (request, env) => {
  const { session } = await authenticateSession(request, env);
  const publicKey = vapidKeys(env)?.publicKey ?? null;
  return json({ publicKey, on: publicKey !== null && (await authStub(env).hasPushSubscription(session.id)) });
});

route("PUT", PUSH, async (request, env) => {
  const { session } = await authenticateSession(request, env);
  if (!vapidKeys(env)) throw new HttpError(404, "push_not_configured");
  unwrap(await authStub(env).setPushSubscription(session.id, await readJson<Record<string, unknown>>(request)));
  return new Response(null, { status: 204 });
});

route("DELETE", PUSH, async (request, env) => {
  const { session } = await authenticateSession(request, env);
  await authStub(env).deletePushSubscription(session.id);
  return new Response(null, { status: 204 });
});
