// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import type { Env } from "../env";

/** The one global AuthDO instance. */
export const authStub = (env: Env) => env.AUTH.get(env.AUTH.idFromName("global"));

/** A workspace's Durable Object, addressed by its immutable id (slugs can be renamed). */
export const workspaceStub = (env: Env, workspaceId: string) =>
  env.WORKSPACE.get(env.WORKSPACE.idFromName(workspaceId));
