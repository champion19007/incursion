/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Docs (pages) on edge. The list and settings come from the synced copy; the document itself is
// not synced (it can be large) and goes through the server: Plane's editor reads it from
// /description/ and saves it there whenever the live socket is not connected.

import type { TRow } from "@plane/edge-sync";
import { iso, isoOrNull } from "./mappers";
import { favoriteIds, notFound, one, route, rows, write, writeExplained } from "./router";
import { EdgeHttpError } from "./session";
import { bodyOf, scope, type TScope } from "./routes";
import type { TEdgeContext } from "./router";

const P = "/api/workspaces/:slug/projects/:projectId";

const parseJson = (value: unknown) => {
  try {
    return JSON.parse(String(value ?? "{}")) as object;
  } catch {
    return {};
  }
};

/** Favourites a doc, or un-favourites it (a favourite record, as the sidebar's favourites use). */
const setFavorite = async (context: TEdgeContext, s: TScope, projectId: string | null, pageId: string, on: boolean) => {
  const existing = await one(s.copy, "SELECT id FROM favorites WHERE entity_identifier = ?", pageId);
  if (on && !existing) {
    await write(context, s.copy, "favorite", "create", context.newId(), {
      entity_type: "page",
      entity_identifier: pageId,
      project_id: projectId,
    });
  }
  if (!on && existing) await write(context, s.copy, "favorite", "delete", String(existing.id), {});
};

/** A private doc's sharing as stored: { userId: "view" | "edit" }. */
const sharesOf = (row: TRow): Record<string, "view" | "edit"> => {
  const parsed = parseJson(row.shared_with) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, "view" | "edit"] => entry[1] === "view" || entry[1] === "edit"
    )
  );
};

const toPage = (row: TRow, s: TScope, favorite: Set<string>) => ({
  shared_access: sharesOf(row)[s.me.id] ?? null,
  id: String(row.id),
  name: String(row.name),
  access: Number(row.access),
  color: String(row.color ?? ""),
  logo_props: parseJson(row.logo_props),
  is_locked: row.is_locked === 1,
  archived_at: isoOrNull(row.archived_at),
  owned_by: String(row.owned_by),
  parent_id: row.parent_id ? String(row.parent_id) : null,
  sort_order: Number(row.sort_order),
  description_html: String(row.description_html ?? "<p></p>"),
  description_json: undefined,
  is_favorite: favorite.has(String(row.id)),
  label_ids: [],
  project_ids: row.project_id ? [String(row.project_id)] : [],
  workspace: s.workspace.id,
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  deleted_at: null,
});

const pagesWhere = async (_context: TEdgeContext, s: TScope, where: string, ...bindings: unknown[]) => {
  const favorite = await favoriteIds(s.copy);
  const found = await rows(
    s.copy,
    `SELECT * FROM pages WHERE ${where} ORDER BY sort_order, created_at, id`,
    ...bindings
  );
  return found.map((row) => toPage(row, s, favorite));
};

const pageById = async (context: TEdgeContext, s: TScope, pageId: string) =>
  (await pagesWhere(context, s, "id = ?", pageId))[0] ?? notFound("page");

const base64 = (bytes: Uint8Array) => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

route("GET", `${P}/pages`, async (_r, context, { slug, projectId }) =>
  pagesWhere(context, await scope(context, slug!), "project_id = ?", projectId)
);

// Every doc in the workspace (project and standalone), archived ones too: the workspace Docs pages.
route("GET", "/api/workspaces/:slug/pages", async (_r, context, { slug }) =>
  pagesWhere(context, await scope(context, slug!), "1 = 1")
);

route("GET", `${P}/archived-pages`, async (_r, context, { slug, projectId }) =>
  pagesWhere(context, await scope(context, slug!), "project_id = ? AND archived_at IS NOT NULL", projectId)
);

route("GET", `${P}/favorite-pages`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return (await pagesWhere(context, s, "project_id = ?", projectId)).filter((page) => page.is_favorite);
});

const MOVE_REFUSALS = {
  codes: {
    move_same_project: "Choose another collection or Standalone.",
    owner_or_admin_required: "Only the doc's owner or an admin can move it.",
    member_required: "You can move docs only where you can write docs.",
    project_not_found: "That collection is not available.",
    page_locked: "Unlock the doc before moving it.",
    page_archived: "Restore the doc before moving it.",
    move_too_many: "Move at most 100 docs, including sub-docs, at a time.",
    owner_not_in_target: "Someone who owns this doc or one of its sub-docs is not in that project.",
  },
};

// Both project docs (/projects/:projectId/pages...) and standalone docs (/pages...) share the same handlers.
for (const base of [P, "/api/workspaces/:slug"]) {
  route("GET", `${base}/pages/:pageId`, async (_r, context, { slug, pageId }) =>
    pageById(context, await scope(context, slug!), pageId!)
  );

  route("POST", `${base}/pages`, async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const body = bodyOf(request.body);
    const id = context.newId();
    const parent = body.parent_id ?? body.parent;
    await write(context, s.copy, "page", "create", id, {
      project_id: projectId ?? null,
      name: typeof body.name === "string" ? body.name : "",
      access: body.access === 1 ? 1 : 0,
      ...(body.logo_props && typeof body.logo_props === "object"
        ? { logo_props: JSON.stringify(body.logo_props) }
        : {}),
      ...(typeof parent === "string" ? { parent_id: parent } : {}),
    });
    // A page created with a document (from a template) keeps it, as duplicates do; without this the
    // template's headings were dropped and the page opened empty and "Untitled".
    if (typeof body.description_binary === "string" && body.description_binary !== "") {
      await context.api.savePageContent(slug!, id, {
        description_binary: body.description_binary,
        description_html: typeof body.description_html === "string" ? body.description_html : "<p></p>",
      });
    }
    return pageById(context, s, id);
  });

  route("PATCH", `${base}/pages/:pageId`, async (request, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    const body = bodyOf(request.body);
    const fields: Record<string, unknown> = {};
    if (typeof body.name === "string") fields.name = body.name;
    if (typeof body.color === "string") fields.color = body.color;
    if (body.logo_props && typeof body.logo_props === "object") fields.logo_props = JSON.stringify(body.logo_props);
    if ("parent_id" in body) fields.parent_id = body.parent_id ?? null;
    if (Object.keys(fields).length > 0) await write(context, s.copy, "page", "update", pageId!, fields);
    return pageById(context, s, pageId!);
  });

  route("POST", `${base}/pages/:pageId/access`, async (request, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    await write(context, s.copy, "page", "update", pageId!, { access: bodyOf(request.body).access === 1 ? 1 : 0 });
    return pageById(context, s, pageId!);
  });

  // Sharing a private doc with project or workspace members, to view or to edit (apps/edge sync/model.ts).
  const SHARES = `${base}/pages/:pageId/shares`;
  route("GET", SHARES, async (_r, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    const row = (await one(s.copy, "SELECT shared_with FROM pages WHERE id = ?", pageId)) ?? notFound("page");
    return Object.entries(sharesOf(row)).map(([user_id, access]) => ({ user_id, access }));
  });
  /** Replaces who the doc is shared with: { shares: [{ user_id, access }] }; the owner only. */
  route("PUT", SHARES, async (request, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    if (!(await one(s.copy, "SELECT id FROM pages WHERE id = ?", pageId))) return notFound("page");
    const shares = bodyOf(request.body).shares;
    const sharedWith = Object.fromEntries(
      (Array.isArray(shares) ? (shares as Record<string, unknown>[]) : [])
        .filter((share) => share.access === "view" || share.access === "edit")
        .map((share) => [String(share.user_id), share.access])
    );
    await writeExplained(
      {
        codes: { owner_required: "Only the doc's owner can share it." },
        fields: { shared_with: "Share only with other members." },
      },
      context,
      s.copy,
      "page",
      "update",
      pageId!,
      { shared_with: JSON.stringify(sharedWith) }
    );
    return null;
  });

  route("POST", `${base}/pages/:pageId/archive`, async (_r, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    const archivedAt = Math.floor(Date.now() / 1000);
    await write(context, s.copy, "page", "update", pageId!, { archived_at: archivedAt });
    return { archived_at: iso(archivedAt) };
  });

  route("DELETE", `${base}/pages/:pageId/archive`, async (_r, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    await write(context, s.copy, "page", "update", pageId!, { archived_at: null });
    return {};
  });

  for (const [method, locked] of [
    ["POST", 1],
    ["DELETE", 0],
  ] as const) {
    route(method, `${base}/pages/:pageId/lock`, async (_r, context, { slug, pageId }) => {
      const s = await scope(context, slug!);
      await write(context, s.copy, "page", "update", pageId!, { is_locked: locked });
      return {};
    });
  }

  route("DELETE", `${base}/pages/:pageId`, async (_r, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    await write(context, s.copy, "page", "delete", pageId!, {});
    return {};
  });

  route("POST", `${base}/favorite-pages/:pageId`, async (_r, context, { slug, projectId, pageId }) => {
    await setFavorite(context, await scope(context, slug!), projectId ?? null, pageId!, true);
    return {};
  });

  route("DELETE", `${base}/favorite-pages/:pageId`, async (_r, context, { slug, projectId, pageId }) => {
    await setFavorite(context, await scope(context, slug!), projectId ?? null, pageId!, false);
    return {};
  });

  // The document: Yjs bytes from the server, and saves merged there.
  route("GET", `${base}/pages/:pageId/description`, async (_r, context, { slug, pageId }) =>
    context.api.pageContent(slug!, pageId!)
  );

  route("PATCH", `${base}/pages/:pageId/description`, async (request, context, { slug, pageId }) => {
    const body = bodyOf(request.body);
    await context.api.savePageContent(slug!, pageId!, {
      description_binary: String(body.description_binary ?? ""),
      description_html: String(body.description_html ?? "<p></p>"),
    });
    return {};
  });

  // A copy next to the original, with the same document.
  route("POST", `${base}/pages/:pageId/duplicate`, async (_r, context, { slug, projectId, pageId }) => {
    const s = await scope(context, slug!);
    const original = (await one(s.copy, "SELECT * FROM pages WHERE id = ?", pageId)) ?? notFound("page");
    const id = context.newId();
    await write(context, s.copy, "page", "create", id, {
      project_id: projectId ?? null,
      name: `${String(original.name)} (copy)`,
      access: Number(original.access),
      logo_props: String(original.logo_props ?? "{}"),
      ...(original.parent_id ? { parent_id: String(original.parent_id) } : {}),
    });
    const content = new Uint8Array(await context.api.pageContent(slug!, pageId!));
    if (content.byteLength > 0) {
      await context.api.savePageContent(slug!, id, {
        description_binary: base64(content),
        description_html: String(original.description_html ?? "<p></p>"),
      });
    }
    return pageById(context, s, id);
  });

  /** Moves a doc, with its sub-docs, to another collection or Standalone (new_project_id: null). */
  route("POST", `${base}/pages/:pageId/move`, async (request, context, { slug, pageId }) => {
    const s = await scope(context, slug!);
    if (!(await one(s.copy, "SELECT id FROM pages WHERE id = ?", pageId))) return notFound("page");
    if ((await s.copy.status()) !== "live") throw new EdgeHttpError(400, { detail: "Go online to move a doc." });
    const raw = bodyOf(request.body).new_project_id;
    const projectId = raw === null || raw === undefined || raw === "" ? null : String(raw);
    await writeExplained(MOVE_REFUSALS, context, s.copy, "page", "update", pageId!, { project_id: projectId });
    return null;
  });

  route("GET", `${base}/pages/:pageId/versions`, async (_r, context, { slug, projectId, pageId }) =>
    context.api.pageVersions(slug!, projectId ?? "", pageId!)
  );

  route(
    "GET",
    `${base}/pages/:pageId/versions/:versionId`,
    async (_r, context, { slug, projectId, pageId, versionId }) =>
      context.api.pageVersion(slug!, projectId ?? "", pageId!, versionId!)
  );

  route(
    "POST",
    `${base}/pages/:pageId/versions/:versionId/restore`,
    async (_r, context, { slug, projectId, pageId, versionId }) => {
      await context.api.restorePageVersion(slug!, projectId ?? "", pageId!, versionId!);
      return {};
    }
  );
}
