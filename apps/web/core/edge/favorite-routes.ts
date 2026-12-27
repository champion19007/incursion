/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Favourites on edge: a person's own shortcuts to projects, cycles, modules, views and docs, and
// folders of them. They sync across devices; the copy holds only this person's favourites.

import type { TRow } from "@plane/edge-sync";
import { projectLogo } from "./mappers";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, scope, type TScope } from "./routes";

const F = "/api/workspaces/:slug/user-favorites";

/** Where each kind of favourite finds its name, so a renamed project shows its new name. */
const SOURCE: Record<string, string> = {
  project: "projects",
  cycle: "cycles",
  module: "modules",
  view: "views",
  page: "pages",
  // A pinned work item (Shortcut's "Pin Story").
  issue: "work_items",
};

const parseJson = (value: unknown) => {
  try {
    return JSON.parse(String(value ?? "{}")) as object;
  } catch {
    return {};
  }
};

/** A favourite in the shape the screens read, or null when what it points at is gone or no longer visible. */
const toFavorite = async (s: TScope, row: TRow) => {
  const type = String(row.entity_type);
  const isFolder = type === "folder";
  const target = isFolder
    ? undefined
    : await one(s.copy, `SELECT * FROM ${SOURCE[type]} WHERE id = ?`, row.entity_identifier);
  if (!isFolder && !target) return null;
  const name = isFolder ? String(row.name) : String(target?.name ?? "");
  return {
    id: String(row.id),
    name,
    entity_type: type,
    entity_identifier: row.entity_identifier ? String(row.entity_identifier) : null,
    entity_data: {
      id: row.entity_identifier ? String(row.entity_identifier) : undefined,
      name,
      logo_props:
        type === "project"
          ? projectLogo(target?.logo_props)
          : target?.logo_props
            ? parseJson(target.logo_props)
            : undefined,
    },
    is_folder: isFolder,
    sort_order: Number(row.sequence),
    sequence: Number(row.sequence),
    parent: row.parent_id ? String(row.parent_id) : null,
    children: [],
    project_id: row.project_id ? String(row.project_id) : null,
    workspace_id: s.workspace.id,
  };
};

const favoritesWhere = async (s: TScope, where: string, ...bindings: unknown[]) => {
  const found = await rows(s.copy, `SELECT * FROM favorites WHERE ${where} ORDER BY sequence DESC, id`, ...bindings);
  const mapped = await Promise.all(found.map((row) => toFavorite(s, row)));
  return mapped.filter((favorite) => favorite !== null);
};

const favoriteById = async (s: TScope, favoriteId: string) =>
  (await favoritesWhere(s, "id = ?", favoriteId))[0] ?? notFound("favorite");

route("GET", F, async (_r, context, { slug }) => favoritesWhere(await scope(context, slug!), "1 = 1"));

route("GET", `${F}/:favoriteId/group`, async (_r, context, { slug, favoriteId }) =>
  favoritesWhere(await scope(context, slug!), "parent_id = ?", favoriteId)
);

/** The app sends { entity_type, entity_identifier, project_id, entity_data: { name }, parent }. */
route("POST", F, async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const type = String(body.entity_type ?? "");
  // Already a favourite (another tab added it): answer with that one.
  if (typeof body.entity_identifier === "string") {
    const existing = await one(s.copy, "SELECT id FROM favorites WHERE entity_identifier = ?", body.entity_identifier);
    if (existing) return favoriteById(s, String(existing.id));
  }
  const top = await one(s.copy, "SELECT max(sequence) AS n FROM favorites");
  const id = context.newId();
  await write(context, s.copy, "favorite", "create", id, {
    entity_type: type,
    ...(type === "folder"
      ? { name: String(body.name ?? bodyOf(body.entity_data).name ?? "") }
      : { entity_identifier: body.entity_identifier, project_id: body.project_id ?? null }),
    ...(typeof body.parent === "string" ? { parent_id: body.parent } : {}),
    // Newest first: the sidebar sorts by sequence, highest on top.
    sequence: Number(top?.n ?? 0) + 10_000,
  });
  return favoriteById(s, id);
});

route("PATCH", `${F}/:favoriteId`, async (request, context, { slug, favoriteId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const fields: Record<string, unknown> = {};
  if (typeof body.name === "string") fields.name = body.name;
  if ("parent" in body) fields.parent_id = typeof body.parent === "string" ? body.parent : null;
  if (typeof body.sequence === "number") fields.sequence = body.sequence;
  if (Object.keys(fields).length > 0) await write(context, s.copy, "favorite", "update", favoriteId!, fields);
  return favoriteById(s, favoriteId!);
});

route("DELETE", `${F}/:favoriteId`, async (_r, context, { slug, favoriteId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "favorite", "delete", favoriteId!, {});
  return {};
});
