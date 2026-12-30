/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TRow } from "@plane/edge-sync";
import { iso, PROJECT_FIELDS, toProject } from "./mappers";
import { favoriteIds, notFound, one, route, rows, write } from "./router";
import { bodyOf, fieldsFor, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

// Projects

/** The key of a person's own settings for a project, their sidebar order among them. */
const projectPropsKey = (slug: string, projectId: string) => `props:${slug}:${projectId}`;

const projectViews = async ({ copy, me, workspace, prefs }: TScope, projectId?: string) => {
  const projects = projectId
    ? await rows(copy, "SELECT * FROM projects WHERE id = ?", projectId)
    : await rows(copy, "SELECT * FROM projects ORDER BY created_at, id");
  const members = await rows(copy, "SELECT project_id, user_id, role FROM project_members");
  const defaults = await rows(copy, "SELECT project_id, id FROM states WHERE is_default = 1");
  const sequences = await rows(copy, "SELECT project_id, max(sequence_id) AS n FROM work_items GROUP BY project_id");
  const pending = await rows(
    copy,
    "SELECT project_id, count(*) AS n FROM intake_items WHERE status = -2 GROUP BY project_id"
  );
  const favorites = await favoriteIds(copy);
  return projects.map((project) => {
    const id = String(project.id);
    const mine = members.find((m) => m.project_id === id && m.user_id === me.id);
    return toProject(project, {
      workspaceId: workspace.id,
      favorite: favorites.has(id),
      // The project's content syncs to members only, so the role is the real membership.
      memberRole: mine ? Number(mine.role) : null,
      // Oldest first until they are dragged.
      sortOrder: mine
        ? (prefs.get<{ sort_order?: number }>(projectPropsKey(workspace.slug, id))?.sort_order ??
          Number(project.created_at))
        : null,
      memberIds: members.filter((m) => m.project_id === id).map((m) => String(m.user_id)),
      defaultStateId: (defaults.find((d) => d.project_id === id)?.id as string | undefined) ?? null,
      nextSequence: Number(sequences.find((s) => s.project_id === id)?.n ?? 0) + 1,
      intakeCount: Number(pending.find((p) => p.project_id === id)?.n ?? 0),
    });
  });
};

const projectView = async (s: TScope, projectId: string) =>
  (await projectViews(s, projectId))[0] ?? notFound("project");

route("GET", "/api/workspaces/:slug/projects", async (_r, context, { slug }) =>
  projectViews(await scope(context, slug!))
);
route("GET", "/api/workspaces/:slug/projects/details", async (_r, context, { slug }) =>
  projectViews(await scope(context, slug!))
);
route("GET", "/api/workspaces/:slug/projects/:projectId", async (_r, context, { slug, projectId }) =>
  projectView(await scope(context, slug!), projectId!)
);

/** New projects start with every feature on (Linear-style); admins switch off what they do not use. */
const NEW_PROJECT_FEATURES = {
  agile_view: true,
  planning_view: true,
  boards_view: true,
  costs_view: true,
  inbox_view: true,
};

/** Sends the change; an ID another project has comes back as the error the forms show beside the field. */
const writeProject = async (...change: Parameters<typeof write>) => {
  try {
    await write(...change);
  } catch (error) {
    if (error instanceof EdgeHttpError && error.data.error === "identifier_taken")
      throw new EdgeHttpError(409, { identifier: ["PROJECT_IDENTIFIER_ALREADY_EXIST"] });
    throw error;
  }
};

route("POST", "/api/workspaces/:slug/projects", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const fields: Record<string, unknown> = { ...NEW_PROJECT_FEATURES, ...fieldsFor(request.body, PROJECT_FIELDS) };
  if (typeof fields.identifier === "string") fields.identifier = fields.identifier.toUpperCase();
  const id = context.newId();
  // The server adds the creator as admin and the default states; wait for them.
  await writeProject(context, s.copy, "project", "create", id, fields, Math.max(context.writeWaitMs, 10_000));
  return projectView(s, id);
});

route("PATCH", "/api/workspaces/:slug/projects/:projectId", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const fields = fieldsFor(request.body, PROJECT_FIELDS);
  if (typeof fields.identifier === "string") fields.identifier = fields.identifier.toUpperCase();
  if (Object.keys(fields).length > 0) await writeProject(context, s.copy, "project", "update", projectId!, fields);
  return projectView(s, projectId!);
});

route("DELETE", "/api/workspaces/:slug/projects/:projectId", async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "project", "delete", projectId!);
  return null;
});

route("GET", "/api/workspaces/:slug/project-identifiers", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const name = String(request.params.name ?? "").toUpperCase();
  const taken = await rows(s.copy, "SELECT identifier FROM projects WHERE identifier = ?", name);
  return { exists: taken.length, identifiers: taken.map((row) => row.identifier) };
});

route("GET", "/api/users/me/workspaces/:slug/project-roles", async (_r, context, { slug }) => {
  const s = await scope(context, slug!);
  const roles: Record<string, number> = {};
  for (const project of await projectViews(s))
    if (project.member_role !== null) roles[project.id] = project.member_role;
  return roles;
});

// Per-user view settings: edge does not store them, so they live in this browser.
const PROPS_DEFAULT = { filters: {}, rich_filters: {}, display_filters: {}, display_properties: {} };
const propsRoutes = (path: string, key: (params: Record<string, string>) => string) => {
  route("GET", path, (_r, context, params) => ({ ...PROPS_DEFAULT, ...context.prefs.get<object>(key(params)) }));
  route("PATCH", path, (request, context, params) => {
    const next = { ...PROPS_DEFAULT, ...context.prefs.get<object>(key(params)), ...bodyOf(request.body) };
    context.prefs.set(key(params), next);
    return next;
  });
};
propsRoutes("/api/workspaces/:slug/projects/:projectId/user-properties", (p) => projectPropsKey(p.slug!, p.projectId!));
propsRoutes("/api/workspaces/:slug/user-properties", (p) => `props:${p.slug}`);

// Project members

const toMembership = (row: TRow) => ({
  id: String(row.id),
  member: String(row.user_id),
  role: Number(row.role),
  original_role: Number(row.role),
  created_at: iso(row.created_at),
});

route("GET", "/api/workspaces/:slug/projects/:projectId/members", async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return (await rows(s.copy, "SELECT * FROM project_members WHERE project_id = ?", projectId!)).map(toMembership);
});

route(
  "GET",
  "/api/workspaces/:slug/projects/:projectId/project-members/me",
  async (_r, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const row = await one(
      s.copy,
      "SELECT * FROM project_members WHERE project_id = ? AND user_id = ?",
      projectId!,
      s.me.id
    );
    return row ? toMembership(row) : notFound("project_member");
  }
);

route("POST", "/api/workspaces/:slug/projects/:projectId/members", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const members = bodyOf(request.body).members;
  const added = [];
  for (const entry of Array.isArray(members) ? (members as { member_id?: string; role?: number }[]) : []) {
    const id = context.newId();
    // oxlint-disable-next-line no-await-in-loop -- each membership is its own checked operation
    await write(context, s.copy, "project_member", "create", id, {
      project_id: projectId,
      user_id: entry.member_id,
      role: Number(entry.role),
    });
    // oxlint-disable-next-line no-await-in-loop -- read back what was just written
    const row = await one(s.copy, "SELECT * FROM project_members WHERE id = ?", id);
    if (row) added.push(toMembership(row));
  }
  return added;
});

route("PATCH", "/api/workspaces/:slug/projects/:projectId/members/:memberId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const role = Number(bodyOf(request.body).role);
  await write(context, s.copy, "project_member", "update", params.memberId!, { role });
  const row = await one(s.copy, "SELECT * FROM project_members WHERE id = ?", params.memberId!);
  return row ? toMembership(row) : notFound("project_member");
});

route("DELETE", "/api/workspaces/:slug/projects/:projectId/members/:memberId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "project_member", "delete", params.memberId!);
  return null;
});

route("POST", "/api/workspaces/:slug/projects/:projectId/members/leave", async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const row = await one(
    s.copy,
    "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId!,
    s.me.id
  );
  if (!row) notFound("project_member");
  await write(context, s.copy, "project_member", "delete", String(row!.id));
  return null;
});
