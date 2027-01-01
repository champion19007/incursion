/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// An axios adapter that answers the UI's API calls in the browser (see the *-routes.ts files), so the
// existing services and MobX stores run unchanged on the edge backend.

import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
// Importing a file adds its routes. A new *-routes.ts file goes in this list.
// oxlint-disable import/no-unassigned-import
import "./account-routes";
import "./project-routes";
import "./state-routes";
import "./work-item-routes";
import "./relation-routes";
import "./attachment-routes";
import "./reaction-routes";
import "./follow-routes";
import "./history-routes";
import "./checklist-routes";
import "./planning-routes";
import "./analytics-routes";
import "./profile-routes";
import "./personal-routes";
import "./archive-routes";
import "./view-routes";
import "./search-routes";
import "./estimate-routes";
import "./intake-routes";
import "./page-routes";
import "./favorite-routes";
import "./notification-routes";
import "./goal-routes";
import "./cost-routes";
import "./epic-routes";
import "./status-routes";
import "./portfolio-routes";
import "./agile-routes";
import "./agile-item-routes";
import "./agile-pack-routes";
import "./agile-integration-routes";
import "./agile-report-routes";
import "./agile-wiki-routes";
import "./automation-routes";
import "./recurrence-routes";
// oxlint-enable import/no-unassigned-import
import { match, type TEdgeContext, type TEdgeRequest } from "./router";
import { explained } from "./refusals";
import { EdgeHttpError } from "./session";

const warned = new Set<string>();

/** Set localStorage "incursion:edge-debug" to "1" to log every call and its status. */
const debugging = () => {
  try {
    return globalThis.localStorage?.getItem("incursion:edge-debug") === "1";
  } catch {
    return false;
  }
};

const toParams = (url: URL, params: unknown): Record<string, string | undefined> => {
  const out: Record<string, string | undefined> = Object.fromEntries(url.searchParams.entries());
  if (params && typeof params === "object") {
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      if (value === undefined || value === null) continue;
      out[key] = Array.isArray(value) ? value.join(",") : String(value);
    }
  }
  return out;
};

const toBody = (data: unknown): unknown => {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
};

/** Builds the request the routes see from an axios config. */
export const toEdgeRequest = (
  config: Pick<InternalAxiosRequestConfig, "url" | "method" | "params" | "data">
): TEdgeRequest => {
  const url = new URL(config.url ?? "/", "http://edge.invalid");
  return {
    method: (config.method ?? "get").toUpperCase(),
    path: url.pathname.replace(/\/+$/, "") || "/",
    params: toParams(url, config.params),
    body: toBody(config.data),
  };
};

/** Runs a request through the routes: [status, body]. */
export const handleEdgeRequest = async (request: TEdgeRequest, context: TEdgeContext): Promise<[number, unknown]> => {
  const found = match(request.method, request.path);
  if (!found) {
    const key = `${request.method} ${request.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, ":id")}`;
    if (!warned.has(key)) {
      warned.add(key);
      console.warn(`[edge] not available yet: ${key}`);
    }
    return [404, { error: "not_available_yet", detail: "This feature is not available yet." }];
  }
  try {
    const data = await found.handler(request, context, found.params);
    return [request.method === "POST" ? 201 : request.method === "DELETE" ? 204 : 200, data ?? null];
  } catch (error) {
    if (error instanceof EdgeHttpError) return [error.status, explained(error.data)];
    console.error("[edge]", request.method, request.path, error);
    return [500, { error: "internal_error", detail: error instanceof Error ? error.message : String(error) }];
  }
};

export const createEdgeAdapter =
  (context: TEdgeContext): AxiosAdapter =>
  async (config) => {
    const request = toEdgeRequest(config);
    const [status, data] = await handleEdgeRequest(request, context);
    if (debugging())
      console.debug("[edge]", request.method, request.path, JSON.stringify(request.body ?? null), status, data);
    const response: AxiosResponse = {
      data,
      status,
      statusText: String(status),
      headers: new AxiosHeaders(),
      config,
      request: {},
    };
    // Same rule as axios: no validateStatus means every status resolves (the UI uses this to
    // read a 401 without triggering its sign-in redirect).
    const validate = config.validateStatus;
    if (!validate || validate(status)) return response;
    throw new AxiosError(
      `Request failed with status code ${status}`,
      status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      {},
      response
    );
  };
