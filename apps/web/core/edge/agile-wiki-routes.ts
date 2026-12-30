/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Agile > Wiki on the edge backend. The wiki is the project's docs: a page's wiki address is its
// slug (pages.slug, unique in the project, checked by the server: apps/edge sync/model.ts), or its
// id when it has none. The wiki links sidebar is the project's own ordered list of links
// (projects.wiki_links), which project admins change.

import type { TRow } from "@plane/edge-sync";
import { planningRole } from "./planning-tools";
import { one, route, rows, writeExplained } from "./router";
import { bodyOf, scope } from "./scope";
import type { TScope } from "./scope";
import { EdgeHttpError } from "./session";

const A = "/api/workspaces/:slug/projects/:projectId/agile";
const PAGE = 20;

const REFUSALS = {
  codes: { slug_taken: "Another page in this project already uses that address." },
  fields: {
    slug: "Use 1-255 letters, digits, - or _.",
    name: "Give the page a title of at most 255 characters.",
    wiki_links: "Each link needs an http(s) address; at most 50 links.",
  },
};

const toWikiPage = (row: TRow, withHtml: boolean) => ({
  id: String(row.id),
  name: String(row.name ?? ""),
  slug: row.slug ? String(row.slug) : null,
  updated_at: new Date(Number(row.updated_at) * 1000).toISOString(),
  ...(withHtml ? { html: String(row.description_html ?? "<p></p>") } : {}),
});

/** The list (?page, ?search), or one page by its address (?slug), in Django's page shape. */
route("GET", `${A}/wiki`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const address = String(request.params.slug ?? "");
  if (address) {
    const row = await one(
      s.copy,
      "SELECT * FROM pages WHERE project_id = ? AND archived_at IS NULL AND (slug = ? OR id = ?)",
      projectId,
      address,
      address
    );
    return { count: row ? 1 : 0, next_page: null, results: row ? [toWikiPage(row, true)] : [] };
  }
  const search = String(request.params.search ?? "").toLocaleLowerCase();
  const all = (
    await rows(s.copy, "SELECT * FROM pages WHERE project_id = ? AND archived_at IS NULL ORDER BY name, id", projectId)
  ).filter((row) =>
    String(row.name ?? "")
      .toLocaleLowerCase()
      .includes(search)
  );
  const number = Math.max(1, Number(request.params.page ?? 1) || 1);
  const offset = (number - 1) * PAGE;
  return {
    count: all.length,
    next_page: offset + PAGE < all.length ? number + 1 : null,
    results: all.slice(offset, offset + PAGE).map((row) => toWikiPage(row, false)),
  };
});

/** A free address made from the title: "How we ship!" is how-we-ship, and the next one how-we-ship-2. */
const addressFor = async (s: TScope, projectId: string, name: string) => {
  const base =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 200) || "page";
  const pages = await rows(s.copy, "SELECT slug FROM pages WHERE project_id = ? AND slug IS NOT NULL", projectId);
  const taken = new Set(pages.map((page) => page.slug));
  let address = base;
  for (let n = 2; taken.has(address); n++) address = `${base}-${n}`;
  return address;
};

/** A new wiki page: { name, slug }, a doc of the project with that address, or one made from its title. */
route("POST", `${A}/wiki`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const body = bodyOf(request.body);
  const id = context.newId();
  const name = String(body.name ?? "").trim();
  await writeExplained(REFUSALS, context, s.copy, "page", "create", id, {
    project_id: projectId,
    name,
    slug: String(body.slug ?? "").trim() || (await addressFor(s, projectId!, name)),
  });
  const row = await one(s.copy, "SELECT * FROM pages WHERE id = ?", id);
  return row ? toWikiPage(row, true) : { id };
});

/** Changes a page's address: { id, slug }. */
route("PATCH", `${A}/wiki`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const body = bodyOf(request.body);
  const pageId = String(body.id ?? "");
  if (!(await one(s.copy, "SELECT id FROM pages WHERE id = ? AND project_id = ?", pageId, projectId))) {
    throw new EdgeHttpError(404, { detail: "Not found." });
  }
  await writeExplained(REFUSALS, context, s.copy, "page", "update", pageId, { slug: String(body.slug ?? "").trim() });
  return null;
});

// Wiki links

type TStoredLink = { id: string; title: string; url: string; created_by: string; created_at: number };

const storedLinks = async (copy: Parameters<typeof one>[0], projectId: string): Promise<TStoredLink[]> => {
  const row = await one(copy, "SELECT wiki_links FROM projects WHERE id = ?", projectId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  try {
    const parsed: unknown = JSON.parse(String(row.wiki_links ?? "[]"));
    return Array.isArray(parsed) ? (parsed as TStoredLink[]) : [];
  } catch {
    return [];
  }
};

route("GET", `${A}/wiki-links`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return (await storedLinks(s.copy, projectId!)).map(({ id, title, url }) => ({ id, title, url }));
});

/** Replaces the list, in order: { links: [{ id?, title, url }] }. Existing links keep their author. */
route("PUT", `${A}/wiki-links`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const known = new Map((await storedLinks(s.copy, projectId!)).map((link) => [link.id, link]));
  const input = bodyOf(request.body).links;
  const now = Math.floor(Date.now() / 1000);
  const links = (Array.isArray(input) ? (input as Record<string, unknown>[]) : []).map((link) => {
    const before = typeof link.id === "string" ? known.get(link.id) : undefined;
    return {
      id: before?.id ?? context.newId(),
      title: String(link.title ?? "").trim(),
      url: String(link.url ?? "").trim(),
      created_by: before?.created_by ?? s.me.id,
      created_at: before?.created_at ?? now,
    };
  });
  await writeExplained(REFUSALS, context, s.copy, "project", "update", projectId!, { wiki_links: links });
  return links.map(({ id, title, url }) => ({ id, title, url }));
});
