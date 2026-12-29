// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The list of addresses the server answers. Each file in this folder adds its own with route();
// index.ts looks them up in the order they were added, so the first match wins.

import type { Env } from "../env";

type TRoute = (request: Request, env: Env, params: Record<string, string>, url: URL) => Promise<Response> | Response;

export const routes: [method: string, pattern: URLPattern, handler: TRoute][] = [];
/** Adds an address. A part such as :slug reaches the handler as params.slug. */
export const route = (method: string, pathname: string, handler: TRoute) =>
  routes.push([method, new URLPattern({ pathname }), handler]);
