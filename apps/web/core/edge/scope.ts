/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ILocalCopy } from "./local-copy";
import { toFields } from "./mappers";
import { notFound, notSupported, type TEdgeContext } from "./router";
import type { TEdgeUser, TEdgeWorkspace } from "./session";

// Helpers

/** A request's body as an object, empty when it is anything else. */
export const bodyOf = (body: unknown): Record<string, unknown> =>
  body && typeof body === "object" ? (body as Record<string, unknown>) : {};

/** A value the UI sends by default for a feature edge lacks; ignored rather than refused. */
const isEmpty = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === "" ||
  value === false ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === "object" && !Array.isArray(value) && Object.keys(value as object).length === 0);

/**
 * The fields to write. Unsupported keys with empty values are ignored; if every non-empty key
 * is unsupported the request is refused, so the UI rolls back instead of showing a change
 * that was never saved.
 */
export const fieldsFor = (body: unknown, keys: Record<string, string>, ignored: string[] = []) => {
  const input = bodyOf(body);
  const { fields, unsupported } = toFields(input, keys, ignored);
  const meaningful = unsupported.filter((key) => !isEmpty(input[key]));
  if (Object.keys(fields).length === 0 && meaningful.length > 0) {
    notSupported(`Not available yet: ${meaningful.join(", ")}`);
  }
  return fields;
};

const workspaceFor = async (context: TEdgeContext, slug: string): Promise<TEdgeWorkspace> =>
  (await context.api.workspaces()).find((workspace) => workspace.slug === slug) ?? notFound("workspace");

export type TScope = { copy: ILocalCopy; me: TEdgeUser; workspace: TEdgeWorkspace; prefs: TEdgeContext["prefs"] };

/** What nearly every route needs: the workspace's synced copy, who is asking, and their settings. */
export const scope = async (context: TEdgeContext, slug: string): Promise<TScope> => {
  const [me, workspace] = await Promise.all([context.api.me(), workspaceFor(context, slug)]);
  return { copy: await context.copy(slug), me, workspace, prefs: context.prefs };
};
