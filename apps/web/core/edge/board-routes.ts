/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Boards and cards on the edge backend (phase 4), answering the fork's endpoints (Django:
// app/views/board.py) from the synced copy. Guests' copies hold none; the server checks every
// write, including card values against the board's fields.

import { BOARD_TEMPLATES, type TRow } from "@plane/edge-sync";
import {
  canEdit,
  descriptionHtml,
  iso,
  matches,
  MEMBER_REQUIRED,
  page,
  planningRole,
  workItemsById,
  type TItems,
} from "./planning-tools";
import { one, route, rows, write, writeExplained } from "./router";
import { bodyOf, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const B = "/api/workspaces/:slug/projects/:projectId/boards";

const MESSAGES = {
  codes: {
    member_required: MEMBER_REQUIRED,
    not_a_project_member: MEMBER_REQUIRED,
    admin_or_creator_required: "Only the creator or a project administrator can change this item.",
    board_archived: "Restore this board before changing cards.",
  },
  fields: {
    name: "Enter a name of up to 255 characters.",
    title: "Enter a title of up to 255 characters.",
    description: "Ensure this field has no more than 10000 characters.",
    fields:
      "Keep existing fields, types and options to preserve card data. You can add fields/options or rename a field.",
    template: "Choose a valid template.",
    properties: "One or more values do not fit this board's fields.",
    work_item_id: "Choose an active work item in this project.",
  },
};

const save = (...args: Parameters<typeof write>) => writeExplained(MESSAGES, ...args);

const parsed = <T>(value: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
};

const toBoard = (row: TRow, s: TScope, role: number) => ({
  id: String(row.id),
  name: String(row.name),
  description: String(row.description ?? ""),
  fields: parsed(row.fields, []),
  template: String(row.template),
  is_archived: row.is_archived === 1,
  can_edit: canEdit(row, s, role),
  created_at: iso(row.created_at),
});

const toCard = (row: TRow, s: TScope, role: number, items: TItems) => ({
  id: String(row.id),
  title: String(row.title),
  description: String(row.description ?? ""),
  properties: parsed(row.properties, {}),
  issue_id: (row.work_item_id as string | null) ?? null,
  work_item: typeof row.work_item_id === "string" ? (items.get(row.work_item_id) ?? null) : null,
  is_archived: row.is_archived === 1,
  can_edit: canEdit(row, s, role),
  created_at: iso(row.created_at),
});

const boardRow = async (s: TScope, projectId: string, boardId: string) => {
  const row = await one(s.copy, "SELECT * FROM boards WHERE id = ? AND project_id = ?", boardId, projectId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

const cardRow = async (s: TScope, boardId: string, cardId: string) => {
  const row = await one(s.copy, "SELECT * FROM board_cards WHERE id = ? AND board_id = ?", cardId, boardId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

const pick = (body: unknown, keys: string[]) => {
  const input = bodyOf(body);
  return Object.fromEntries(keys.filter((key) => key in input).map((key) => [key, input[key]]));
};

// ---------------------------------------------------------------- boards

route("GET", `/api/workspaces/:slug/projects/:projectId/board-templates`, async (_r, context, { slug, projectId }) => {
  await planningRole(await scope(context, slug!), projectId!);
  // The Task board first, as in Django.
  const ids = ["kanban", ...Object.keys(BOARD_TEMPLATES).filter((id) => id !== "kanban")];
  return ids.map((id) => {
    const { name, description, fields } = BOARD_TEMPLATES[id]!;
    return { id, name, description, fields };
  });
});

route("GET", B, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  const list = (
    await rows(s.copy, "SELECT * FROM boards WHERE project_id = ? ORDER BY created_at DESC, id", projectId)
  ).filter((row) => matches(row.name, request.params.search));
  const result = page(list, request.params);
  return { ...result, results: result.results.map((row) => toBoard(row, s, role)) };
});

route("POST", B, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  const input = bodyOf(request.body);
  const fields = pick(input, ["name", "description", "fields"]);
  if (input.template_id !== undefined) fields.template = input.template_id;
  const id = context.newId();
  await save(context, s.copy, "board", "create", id, { ...fields, project_id: projectId });
  return toBoard(await boardRow(s, projectId!, id), s, role);
});

route("GET", `${B}/:boardId`, async (_r, context, { slug, projectId, boardId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  return toBoard(await boardRow(s, projectId!, boardId!), s, role);
});

route("PATCH", `${B}/:boardId`, async (request, context, { slug, projectId, boardId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  const board = await boardRow(s, projectId!, boardId!);
  if (!canEdit(board, s, role)) throw new EdgeHttpError(403, { detail: MESSAGES.codes.admin_or_creator_required });
  if ("template_id" in bodyOf(request.body)) {
    throw new EdgeHttpError(400, { template_id: ["Templates apply when creating a board."] });
  }
  const fields = pick(request.body, ["name", "description", "fields", "is_archived"]);
  if (Object.keys(fields).length > 0) await save(context, s.copy, "board", "update", boardId!, fields);
  return toBoard(await boardRow(s, projectId!, boardId!), s, role);
});

// ---------------------------------------------------------------- cards

route("GET", `${B}/:boardId/cards`, async (request, context, { slug, projectId, boardId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  await boardRow(s, projectId!, boardId!);
  const items = await workItemsById(s, projectId!);
  const list = (
    await rows(s.copy, "SELECT * FROM board_cards WHERE board_id = ? ORDER BY created_at, id", boardId)
  ).filter((row) => matches(row.title, request.params.search));
  const result = page(list, request.params);
  return { ...result, results: result.results.map((row) => toCard(row, s, role, items)) };
});

/** The card form's fields in the sync engine's names. */
const cardFields = (body: unknown) => {
  const fields = pick(body, ["title", "description", "properties", "is_archived"]);
  const input = bodyOf(body);
  if ("issue_id" in input) fields.work_item_id = input.issue_id === "" ? null : input.issue_id;
  return fields;
};

route("POST", `${B}/:boardId/cards`, async (request, context, { slug, projectId, boardId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  const board = await boardRow(s, projectId!, boardId!);
  if (board.is_archived === 1) throw new EdgeHttpError(400, { detail: "Restore this board before adding cards." });
  const id = context.newId();
  await save(context, s.copy, "board_card", "create", id, { ...cardFields(request.body), board_id: boardId });
  return toCard(await cardRow(s, boardId!, id), s, role, await workItemsById(s, projectId!));
});

route("PATCH", `${B}/:boardId/cards/:cardId`, async (request, context, { slug, projectId, boardId, cardId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  await boardRow(s, projectId!, boardId!);
  const card = await cardRow(s, boardId!, cardId!);
  if (!canEdit(card, s, role)) throw new EdgeHttpError(403, { detail: MESSAGES.codes.admin_or_creator_required });
  const fields = cardFields(request.body);
  if (fields.properties && typeof fields.properties === "object" && !Array.isArray(fields.properties)) {
    // Django merges: the values sent replace those fields' values; the rest are kept.
    fields.properties = { ...parsed<Record<string, unknown>>(card.properties, {}), ...fields.properties };
  }
  if (Object.keys(fields).length > 0) await save(context, s.copy, "board_card", "update", cardId!, fields);
  return toCard(await cardRow(s, boardId!, cardId!), s, role, await workItemsById(s, projectId!));
});

/** A card becomes a work item with its title and description, and links to it. */
route("POST", `${B}/:boardId/cards/:cardId/convert`, async (_r, context, { slug, projectId, boardId, cardId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  const board = await boardRow(s, projectId!, boardId!);
  const card = await cardRow(s, boardId!, cardId!);
  if (!canEdit(card, s, role)) throw new EdgeHttpError(403, { detail: MESSAGES.codes.admin_or_creator_required });
  if (typeof card.work_item_id !== "string") {
    if (card.is_archived === 1 || board.is_archived === 1) {
      throw new EdgeHttpError(400, { detail: "Restore this board and card before creating work." });
    }
    const itemId = context.newId();
    await save(context, s.copy, "work_item", "create", itemId, {
      project_id: projectId,
      name: String(card.title),
      description_html: descriptionHtml(card.description),
    });
    await save(context, s.copy, "board_card", "update", cardId!, { work_item_id: itemId });
  }
  return toCard(await cardRow(s, boardId!, cardId!), s, role, await workItemsById(s, projectId!));
});
