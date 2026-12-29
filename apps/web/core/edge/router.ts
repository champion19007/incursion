/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TEntity, TOpType, TRow } from "@plane/edge-sync";
import type { ILocalCopy } from "./local-copy";
import { EdgeHttpError, type IEdgeApi, type IPrefs } from "./session";

export type TEdgeRequest = {
  method: string;
  /** Path without query string or trailing slash, e.g. /api/workspaces/acme/projects */
  path: string;
  params: Record<string, string | undefined>;
  body: unknown;
};

export type TEdgeContext = {
  api: IEdgeApi;
  prefs: IPrefs;
  /** The workspace's synced copy, ready to read. */
  copy(slug: string): Promise<ILocalCopy>;
  newId(): string;
  /** How long a write waits for the server's answer while online, in ms. */
  writeWaitMs: number;
  /** The page the user is on (the sign-in form behaves differently on /sign-up). */
  currentPath(): string;
};

export type TPathParams = Record<string, string>;
type THandler = (request: TEdgeRequest, context: TEdgeContext, params: TPathParams) => Promise<unknown> | unknown;

const routes: { method: string; parts: string[]; handler: THandler }[] = [];

const split = (path: string) => path.split("/").filter(Boolean);

/** Adds an address. A part such as :slug reaches the handler as params.slug. */
export const route = (method: string, pattern: string, handler: THandler) => {
  routes.push({ method, parts: split(pattern), handler });
};

/** Finds the handler for a request, or undefined when edge does not serve that endpoint. */
export const match = (method: string, path: string): { handler: THandler; params: TPathParams } | undefined => {
  const parts = split(path);
  for (const candidate of routes) {
    if (candidate.method !== method || candidate.parts.length !== parts.length) continue;
    const params: TPathParams = {};
    const ok = candidate.parts.every((part, index) => {
      const actual = decodeURIComponent(parts[index] ?? "");
      if (part.startsWith(":")) {
        params[part.slice(1)] = actual;
        return true;
      }
      return part === actual;
    });
    if (ok) return { handler: candidate.handler, params };
  }
  return undefined;
};

/** Answers 404 for a thing that is not there. */
export const notFound = (what: string): never => {
  throw new EdgeHttpError(404, { error: `${what}_not_found`, detail: `${what} not found` });
};

/** Answers that a feature is not available yet. */
export const notSupported = (detail: string): never => {
  throw new EdgeHttpError(400, { error: "not_available_yet", detail });
};

/** Every row of a query on the synced copy. */
export const rows = (copy: ILocalCopy, sql: string, ...bindings: unknown[]): Promise<TRow[]> =>
  copy.query(sql, bindings);

/** Ids of what this person favourited (the copy holds only their own favourites). */
export const favoriteIds = async (copy: ILocalCopy) =>
  new Set((await rows(copy, "SELECT entity_identifier FROM favorites")).map((row) => String(row.entity_identifier)));

/** The first row of a query on the synced copy. */
export const one = async (copy: ILocalCopy, sql: string, ...bindings: unknown[]) =>
  (await rows(copy, sql, ...bindings))[0];

/**
 * Makes an edit through the sync engine. While online it waits briefly for the server so a
 * refusal (permissions, validation, a taken name) reaches the UI as an error, as the API did.
 * Offline, the edit stays queued and the UI gets the optimistic result.
 */
/** A custom project role's refusal (role_forbids_<capability>) in Django's words, else undefined. */
export const roleRefusal = (code: string) =>
  code.startsWith("role_forbids_")
    ? `Your project role does not permit ${code.slice("role_forbids_".length).replaceAll("_", " ")}.`
    : {
        approval_required: "This needs an approver. They have been asked, and can move it there.",
        license_required: "Your workspace's plan does not include this.",
      }[code];

/**
 * write() for the fork's feature screens, which show Django's messages: a refusal with a known
 * code becomes {detail: message}, and a refused field becomes {field: [message]}.
 */
export const writeExplained = async (
  messages: { codes: Record<string, string>; fields?: Record<string, string> },
  ...args: Parameters<typeof write>
) => {
  try {
    await write(...args);
  } catch (error) {
    if (!(error instanceof EdgeHttpError) || typeof error.data.error !== "string") throw error;
    const code = typeof error.data.code === "string" ? error.data.code : error.data.error;
    const field = typeof error.data.field === "string" ? error.data.field : undefined;
    if (code === "invalid_field" && field) {
      throw new EdgeHttpError(400, { [field]: [messages.fields?.[field] ?? "This value is not valid."] });
    }
    const message = messages.codes[code] ?? roleRefusal(code);
    if (message) throw new EdgeHttpError(error.status, { detail: message });
    throw error;
  }
};

/**
 * Everyday actions apply to the local copy and return at once; the server confirms behind (as in
 * Linear). If it refuses, the change is undone and live-refresh says so. Forms for settings-like
 * things (cycles, labels, states...) still wait, so their errors show in the form.
 */
const INSTANT: ReadonlySet<TEntity> = new Set<TEntity>([
  "work_item",
  "comment",
  "reaction",
  "vote",
  "work_item_relation",
  "work_item_link",
  "checklist_item",
  "work_item_subscription",
  "notification",
  "favorite",
  "board_card",
  "intake_item",
]);

/** Edits a request is still waiting for: their refusal reaches the screen as that request's error. */
const awaited = new Set<string>();
/** Whether a screen is still waiting for the server's answer to this change. */
export const isAwaited = (opId: string) => awaited.has(opId);

export const write = async (
  context: TEdgeContext,
  copy: ILocalCopy,
  entity: TEntity,
  type: TOpType,
  entityId: string,
  fields: Record<string, unknown> = {},
  waitMs?: number
) => {
  const op = await copy.mutate(entity, type, entityId, fields);
  const wait = waitMs ?? (INSTANT.has(entity) ? 0 : context.writeWaitMs);
  if (wait <= 0 || (await copy.status()) !== "live") return;
  awaited.add(op.id);
  let outcome: Awaited<ReturnType<ILocalCopy["outcome"]>>;
  try {
    outcome = await copy.outcome(op.id, wait);
  } finally {
    awaited.delete(op.id);
  }
  if (outcome.state === "rejected") {
    const { status, code, field } = outcome.rejection;
    // The screens show `error`: a role refusal gives a sentence there, with the code apart.
    const refusal = roleRefusal(code);
    throw new EdgeHttpError(
      status,
      refusal
        ? { error: refusal, code, detail: refusal }
        : { error: code, detail: field ? `${field}: ${code}` : code, ...(field ? { field } : {}) }
    );
  }
};
