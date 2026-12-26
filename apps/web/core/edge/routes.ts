/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The API endpoints the existing UI calls, answered in the browser for the edge backend:
// reads from the workspace's synced copy, writes as sync operations, account data from the
// edge API. Endpoints for features not on edge yet are not listed; the adapter answers them
// with "not available yet".

import type { TRow } from "@plane/edge-sync";
import { queryWorkItems } from "./issue-query";
import type { ILocalCopy } from "./local-copy";
import {
  LABEL_FIELDS,
  SECTION_FIELDS,
  PROJECT_FIELDS,
  STATE_FIELDS,
  WORK_ITEM_FIELDS,
  iso,
  toComment,
  toFields,
  toLabel,
  toSection,
  toProject,
  toState,
  toWorkItem,
} from "./mappers";
import { favoriteIds, notFound, notSupported, one, route, rows, write, type TEdgeContext } from "./router";
import { EdgeHttpError, type TEdgeMember, type TEdgeUser, type TEdgeWorkspace } from "./session";

// Helpers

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

export const scope = async (context: TEdgeContext, slug: string): Promise<TScope> => {
  const [me, workspace] = await Promise.all([context.api.me(), workspaceFor(context, slug)]);
  return { copy: await context.copy(slug), me, workspace, prefs: context.prefs };
};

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

route("POST", "/api/workspaces/:slug/projects", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const fields: Record<string, unknown> = { ...NEW_PROJECT_FEATURES, ...fieldsFor(request.body, PROJECT_FIELDS) };
  if (typeof fields.identifier === "string") fields.identifier = fields.identifier.toUpperCase();
  const id = context.newId();
  try {
    // The server adds the creator as admin and the default states; wait for them.
    await write(context, s.copy, "project", "create", id, fields, Math.max(context.writeWaitMs, 10_000));
  } catch (error) {
    // The form shows its own message for a taken identifier, keyed like Django's error.
    if (error instanceof EdgeHttpError && error.data.error === "name_taken") {
      throw new EdgeHttpError(409, { identifier: ["PROJECT_IDENTIFIER_ALREADY_EXIST"] });
    }
    throw error;
  }
  return projectView(s, id);
});

route("PATCH", "/api/workspaces/:slug/projects/:projectId", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const fields = fieldsFor(request.body, PROJECT_FIELDS);
  if (typeof fields.identifier === "string") fields.identifier = fields.identifier.toUpperCase();
  if (Object.keys(fields).length > 0) await write(context, s.copy, "project", "update", projectId!, fields);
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

// States

const statesOf = async (s: TScope, projectId?: string) =>
  (projectId
    ? await rows(s.copy, "SELECT * FROM states WHERE project_id = ? AND is_triage = 0 ORDER BY sort_order", projectId)
    : await rows(s.copy, "SELECT * FROM states WHERE is_triage = 0 ORDER BY project_id, sort_order")
  ).map((row) => toState(row, { workspaceId: s.workspace.id }));

const stateView = async (s: TScope, stateId: string) => {
  const row = await one(s.copy, "SELECT * FROM states WHERE id = ?", stateId);
  return row ? toState(row, { workspaceId: s.workspace.id }) : notFound("state");
};

route("GET", "/api/workspaces/:slug/states", async (_r, context, { slug }) => statesOf(await scope(context, slug!)));
route("GET", "/api/workspaces/:slug/projects/:projectId/states", async (_r, context, { slug, projectId }) =>
  statesOf(await scope(context, slug!), projectId)
);
route("GET", "/api/workspaces/:slug/projects/:projectId/states/:stateId", async (_r, context, { slug, stateId }) =>
  stateView(await scope(context, slug!), stateId!)
);

route("POST", "/api/workspaces/:slug/projects/:projectId/states", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  await write(context, s.copy, "state", "create", id, {
    ...fieldsFor(request.body, STATE_FIELDS),
    project_id: projectId,
  });
  return stateView(s, id);
});

const updateState = async (request: { body: unknown }, context: TEdgeContext, slug: string, stateId: string) => {
  const s = await scope(context, slug);
  const fields = fieldsFor(request.body, STATE_FIELDS, ["project_id", "workspace_id", "id"]);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "state", "update", stateId, fields);
  return stateView(s, stateId);
};
route("PATCH", "/api/workspaces/:slug/projects/:projectId/states/:stateId", (request, context, params) =>
  updateState(request, context, params.slug!, params.stateId!)
);
route("PUT", "/api/workspaces/:slug/projects/:projectId/states/:stateId", (request, context, params) =>
  updateState(request, context, params.slug!, params.stateId!)
);
route("POST", "/api/workspaces/:slug/projects/:projectId/states/:stateId/mark-default", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "state", "update", params.stateId!, { is_default: true });
  return stateView(s, params.stateId!);
});
route("DELETE", "/api/workspaces/:slug/projects/:projectId/states/:stateId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "state", "delete", params.stateId!);
  return null;
});

// Labels

const labelsOf = async (s: TScope, projectId?: string) =>
  (projectId
    ? await rows(s.copy, "SELECT * FROM labels WHERE project_id = ? ORDER BY sort_order", projectId)
    : await rows(s.copy, "SELECT * FROM labels ORDER BY project_id, sort_order")
  ).map((row) => toLabel(row, { workspaceId: s.workspace.id }));

const labelView = async (s: TScope, labelId: string) => {
  const row = await one(s.copy, "SELECT * FROM labels WHERE id = ?", labelId);
  return row ? toLabel(row, { workspaceId: s.workspace.id }) : notFound("label");
};

route("GET", "/api/workspaces/:slug/labels", async (_r, context, { slug }) => labelsOf(await scope(context, slug!)));
route("GET", "/api/workspaces/:slug/projects/:projectId/issue-labels", async (_r, context, { slug, projectId }) =>
  labelsOf(await scope(context, slug!), projectId)
);
route(
  "POST",
  "/api/workspaces/:slug/projects/:projectId/issue-labels",
  async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const id = context.newId();
    await write(context, s.copy, "label", "create", id, {
      ...fieldsFor(request.body, LABEL_FIELDS, ["parent"]),
      project_id: projectId,
    });
    return labelView(s, id);
  }
);
route("PATCH", "/api/workspaces/:slug/projects/:projectId/issue-labels/:labelId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const fields = fieldsFor(request.body, LABEL_FIELDS, ["parent", "project_id", "workspace_id", "id"]);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "label", "update", params.labelId!, fields);
  return labelView(s, params.labelId!);
});
route("DELETE", "/api/workspaces/:slug/projects/:projectId/issue-labels/:labelId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "label", "delete", params.labelId!);
  return null;
});

// Sections

const sectionsOf = async (s: TScope, projectId: string) =>
  (await rows(s.copy, "SELECT * FROM sections WHERE project_id = ? ORDER BY sort_order, created_at", projectId)).map(
    (row) => toSection(row, { workspaceId: s.workspace.id })
  );

const sectionView = async (s: TScope, sectionId: string) => {
  const row = await one(s.copy, "SELECT * FROM sections WHERE id = ?", sectionId);
  return row ? toSection(row, { workspaceId: s.workspace.id }) : notFound("section");
};

route("GET", "/api/workspaces/:slug/projects/:projectId/sections", async (_r, context, { slug, projectId }) =>
  sectionsOf(await scope(context, slug!), projectId!)
);
route("POST", "/api/workspaces/:slug/projects/:projectId/sections", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  await write(context, s.copy, "section", "create", id, {
    ...fieldsFor(request.body, SECTION_FIELDS),
    project_id: projectId,
  });
  return sectionView(s, id);
});
route("PATCH", "/api/workspaces/:slug/projects/:projectId/sections/:sectionId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const fields = fieldsFor(request.body, SECTION_FIELDS, ["project_id", "workspace_id", "id"]);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "section", "update", params.sectionId!, fields);
  return sectionView(s, params.sectionId!);
});
route("DELETE", "/api/workspaces/:slug/projects/:projectId/sections/:sectionId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "section", "delete", params.sectionId!);
  return null;
});

// Work items

export const WORK_ITEM_SELECT = `
  SELECT w.*, s.state_group AS state_group,
    (SELECT count(*) FROM work_items c WHERE c.parent_id = w.id) AS sub_count,
    (SELECT count(*) FROM work_items c JOIN states cs ON cs.id = c.state_id
      WHERE c.parent_id = w.id AND cs.state_group = 'completed') AS sub_done_count,
    (SELECT count(*) FROM work_item_links l WHERE l.work_item_id = w.id) AS link_count,
    (SELECT count(*) FROM work_item_attachments a WHERE a.work_item_id = w.id) AS attachment_count
  FROM work_items w LEFT JOIN states s ON s.id = w.state_id`;

/** Work waiting in intake (pending, declined, snoozed or duplicate) stays out of the project's lists. */
export const OUT_OF_INTAKE = "w.id NOT IN (SELECT work_item_id FROM intake_items WHERE status IN (-2, -1, 0, 2))";

export const toItem = (row: TRow) =>
  toWorkItem(row, {
    subIssuesCount: Number(row.sub_count ?? 0),
    subIssuesDoneCount: Number(row.sub_done_count ?? 0),
    stateGroup: (row.state_group as string) ?? null,
    linkCount: Number(row.link_count ?? 0),
    attachmentCount: Number(row.attachment_count ?? 0),
  });

export const workItemsOf = async (copy: ILocalCopy, projectId: string) =>
  (
    await rows(
      copy,
      `${WORK_ITEM_SELECT} WHERE w.project_id = ? AND w.archived_at IS NULL AND ${OUT_OF_INTAKE}`,
      projectId
    )
  ).map(toItem);

export const workItemView = async (s: TScope, itemId: string) => {
  const row = await one(s.copy, `${WORK_ITEM_SELECT} WHERE w.id = ?`, itemId);
  if (!row) return notFound("work_item");
  // The work item page reads its links and attachments from here.
  const [links, attachments, reactions] = await Promise.all([
    rows(s.copy, "SELECT * FROM work_item_links WHERE work_item_id = ? ORDER BY created_at, id", itemId),
    rows(s.copy, "SELECT * FROM work_item_attachments WHERE work_item_id = ? ORDER BY created_at, id", itemId),
    reactionsOf(s, "work_item_id = ? AND comment_id IS NULL", itemId),
  ]);
  return {
    ...toItem(row),
    is_subscribed: await isFollowing(s, itemId),
    issue_reactions: reactions,
    issue_attachments: attachments.map((attachment) => toAttachment(attachment, s.workspace.slug)),
    issue_link: links.map(toLink),
    issue_relation: [],
    issue_related: [],
  };
};

// Keys the UI sends on create/update that edge derives itself or does not have yet.
const WORK_ITEM_IGNORED = ["id", "project_id", "workspace", "sequence_id", "tempId", "sourceIssueId", "type_id"];

route("GET", "/api/workspaces/:slug/projects/:projectId/issues", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return queryWorkItems(await workItemsOf(s.copy, projectId!), request.params);
});

// An old-style work item link (/projects/:id/issues/:id) asks for the item's key, then redirects.
route("GET", "/api/workspaces/:slug/projects/:projectId/issues/:issueId/meta", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  const row = await one(
    s.copy,
    "SELECT p.identifier, w.sequence_id FROM work_items w JOIN projects p ON p.id = w.project_id WHERE w.id = ? AND w.project_id = ?",
    params.issueId!,
    params.projectId!
  );
  if (!row) throw new EdgeHttpError(404, { error: "Work item not found." });
  return { project_identifier: String(row.identifier), sequence_id: String(row.sequence_id) };
});

// The Projects list's counts per project.
const toProjectCountMap = (list: Record<string, unknown>[]) =>
  new Map(list.map((r) => [String(r.pid), Number(r.n ?? 0)]));

route("GET", "/api/workspaces/:slug/project-stats", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const wanted = request.params.project_ids?.split(",").filter(Boolean);
  const projects = await rows(s.copy, "SELECT id FROM projects WHERE archived_at IS NULL");
  const ids = projects.map((p) => String(p.id)).filter((id) => !wanted || wanted.includes(id));
  if (ids.length === 0) return [];
  const [workStats, cycleCounts, moduleCounts, memberCounts] = await Promise.all([
    rows(
      s.copy,
      `SELECT w.project_id AS pid,
         count(*) AS total_issues,
         sum(CASE WHEN st.state_group = 'completed' THEN 1 ELSE 0 END) AS completed_issues
       FROM work_items w
       LEFT JOIN states st ON st.id = w.state_id
       WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}
       GROUP BY w.project_id`
    ),
    rows(s.copy, "SELECT project_id AS pid, count(*) AS n FROM cycles WHERE archived_at IS NULL GROUP BY project_id"),
    rows(s.copy, "SELECT project_id AS pid, count(*) AS n FROM modules WHERE archived_at IS NULL GROUP BY project_id"),
    rows(s.copy, "SELECT project_id AS pid, count(*) AS n FROM project_members GROUP BY project_id"),
  ]);
  const workByProject = new Map(
    workStats.map((r) => [
      String(r.pid),
      { total: Number(r.total_issues ?? 0), completed: Number(r.completed_issues ?? 0) },
    ])
  );
  const cyclesByProject = toProjectCountMap(cycleCounts);
  const modulesByProject = toProjectCountMap(moduleCounts);
  const membersByProject = toProjectCountMap(memberCounts);
  return ids.map((id) => ({
    id,
    total_issues: workByProject.get(id)?.total ?? 0,
    completed_issues: workByProject.get(id)?.completed ?? 0,
    total_cycles: cyclesByProject.get(id) ?? 0,
    total_modules: modulesByProject.get(id) ?? 0,
    total_members: membersByProject.get(id) ?? 0,
  }));
});

// Views > All work items: every project in the synced copy, filtered like a project's list.
route("GET", "/api/workspaces/:slug/issues", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const all = await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}`);
  return queryWorkItems(all.map(toItem), request.params);
});

route(
  "GET",
  "/api/workspaces/:slug/projects/:projectId/archived-issues",
  async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const archived = await rows(
      s.copy,
      `${WORK_ITEM_SELECT} WHERE w.project_id = ? AND w.archived_at IS NOT NULL`,
      projectId
    );
    return queryWorkItems(archived.map(toItem), request.params);
  }
);

route("GET", "/api/workspaces/:slug/projects/:projectId/issues/list", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const wanted = new Set(
    String(request.params.issues ?? "")
      .split(",")
      .filter(Boolean)
  );
  return (await workItemsOf(s.copy, projectId!)).filter((item) => wanted.size === 0 || wanted.has(item.id));
});

route("GET", "/api/workspaces/:slug/projects/:projectId/issues/:issueId", async (_r, context, { slug, issueId }) =>
  workItemView(await scope(context, slug!), issueId!)
);

/** The work item's own page (/browse/LCH-12) finds it by project identifier and number. */
route("GET", "/api/workspaces/:slug/work-items/:key", async (_r, context, { slug, key }) => {
  const s = await scope(context, slug!);
  const [, identifier, sequence] = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(key!) ?? [];
  const found = await one(
    s.copy,
    `SELECT w.id FROM work_items w JOIN projects p ON p.id = w.project_id
     WHERE p.identifier = ? AND w.sequence_id = ?`,
    String(identifier ?? "").toUpperCase(),
    Number(sequence)
  );
  return found ? workItemView(s, String(found.id)) : notFound("work_item");
});

/** Creates a work item from the create form; used by the project list and by intake. */
export const createWorkItem = async (context: TEdgeContext, s: TScope, projectId: string, body: unknown) => {
  const fields = fieldsFor(body, WORK_ITEM_FIELDS, WORK_ITEM_IGNORED);
  // The create form sends these empty when the item goes in no cycle, module or estimate.
  if (fields.cycle_id === null) delete fields.cycle_id;
  if (fields.module_ids === null) delete fields.module_ids;
  if (fields.estimate_point === null) delete fields.estimate_point;
  const id = context.newId();
  await write(context, s.copy, "work_item", "create", id, { ...fields, project_id: projectId });
  return id;
};

route("POST", "/api/workspaces/:slug/projects/:projectId/issues", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return workItemView(s, await createWorkItem(context, s, projectId!, request.body));
});

route("PATCH", "/api/workspaces/:slug/projects/:projectId/issues/:issueId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const fields = fieldsFor(request.body, WORK_ITEM_FIELDS, WORK_ITEM_IGNORED);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "work_item", "update", params.issueId!, fields);
  return workItemView(s, params.issueId!);
});

route("DELETE", "/api/workspaces/:slug/projects/:projectId/issues/:issueId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "work_item", "delete", params.issueId!);
  return null;
});

/** One work-item activity row (with its item and project joined) in the activity feed's shape. */
export const toActivity = (s: TScope, row: TRow, members: TEdgeMember[]) => {
  const member = members.find((m) => m.userId === row.actor_id);
  const at = iso(row.created_at);
  return {
    id: String(row.id),
    workspace: s.workspace.id,
    workspace_detail: { id: s.workspace.id, slug: s.workspace.slug, name: s.workspace.name },
    project: String(row.project_id),
    project_detail: {
      id: String(row.project_id),
      identifier: String(row.identifier),
      name: String(row.project_name),
    },
    issue: String(row.work_item_id),
    issue_detail: {
      id: String(row.work_item_id),
      name: String(row.item_name),
      sequence_id: Number(row.sequence_id),
    },
    actor: String(row.actor_id),
    actor_detail: {
      id: String(row.actor_id),
      display_name: member?.displayName ?? "",
      first_name: member?.displayName ?? "",
      last_name: "",
      avatar_url: "",
      is_bot: false,
    },
    created_at: at,
    updated_at: at,
    created_by: String(row.created_by),
    updated_by: String(row.created_by),
    attachments: [],
    verb: String(row.verb),
    field: row.field === null ? null : String(row.field),
    old_value: String(row.old_value ?? ""),
    new_value: String(row.new_value ?? ""),
    old_identifier: row.old_identifier === null ? null : String(row.old_identifier),
    new_identifier: row.new_identifier === null ? null : String(row.new_identifier),
    comment: undefined,
    epoch: Number(row.created_at),
    issue_comment: null,
  };
};

// Work-item history: comments and the activity the server wrote (sync/activity.ts), from the copy.
route("GET", "/api/workspaces/:slug/projects/:projectId/issues/:issueId/history", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const members = await context.api.members(params.slug!).catch(() => []);
  if (request.params.activity_type === "issue-property") {
    const activities = await rows(
      s.copy,
      `SELECT a.*, w.name AS item_name, w.sequence_id, p.identifier, p.name AS project_name
       FROM work_item_activities a JOIN work_items w ON w.id = a.work_item_id JOIN projects p ON p.id = a.project_id
       WHERE a.work_item_id = ? AND a.created_at >= ? ORDER BY a.created_at, a.id`,
      params.issueId!,
      // The feed asks only for what is newer than its last entry. Times are whole seconds, so the
      // same second is included and the store drops what it already has.
      request.params.created_at__gt ? Math.floor(Date.parse(request.params.created_at__gt) / 1000) || 0 : 0
    );
    return activities.map((row) => toActivity(s, row, members));
  }
  if (request.params.activity_type !== "issue-comment") return [];
  const comments = await rows(
    s.copy,
    "SELECT * FROM comments WHERE work_item_id = ? ORDER BY created_at, id",
    params.issueId!
  );
  const reactions = await reactionsOf(s, "work_item_id = ? AND comment_id IS NOT NULL", params.issueId!);
  return comments.map((row) => {
    const member = members.find((m) => m.userId === row.created_by);
    return toComment(row, {
      workspaceId: s.workspace.id,
      actor: member ? { id: member.userId, display_name: member.displayName } : undefined,
      reactions: reactions.filter((reaction) => reaction.comment === row.id),
    });
  });
});

const commentView = async (s: TScope, context: TEdgeContext, slug: string, commentId: string) => {
  const row = await one(s.copy, "SELECT * FROM comments WHERE id = ?", commentId);
  if (!row) return notFound("comment");
  const members = await context.api.members(slug).catch(() => []);
  const member = members.find((m) => m.userId === row.created_by);
  return toComment(row, {
    workspaceId: s.workspace.id,
    actor: member ? { id: member.userId, display_name: member.displayName } : undefined,
    reactions: await reactionsOf(s, "comment_id = ?", commentId),
  });
};

route(
  "POST",
  "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments",
  async (request, context, params) => {
    const s = await scope(context, params.slug!);
    const body = bodyOf(request.body);
    const html = body.comment_html;
    if (typeof html !== "string" || !html.trim()) throw new EdgeHttpError(400, { error: "comment_required" });
    const parentId = typeof body.parent_id === "string" && body.parent_id ? body.parent_id : null;
    const id = context.newId();
    await write(context, s.copy, "comment", "create", id, {
      work_item_id: params.issueId,
      body_html: html,
      ...(parentId ? { parent_id: parentId } : {}),
    });
    return commentView(s, context, params.slug!, id);
  }
);

route(
  "PATCH",
  "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments/:commentId",
  async (request, context, params) => {
    const s = await scope(context, params.slug!);
    const html = bodyOf(request.body).comment_html;
    if (typeof html === "string")
      await write(context, s.copy, "comment", "update", params.commentId!, { body_html: html });
    return commentView(s, context, params.slug!, params.commentId!);
  }
);

route(
  "DELETE",
  "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments/:commentId",
  async (_r, context, params) => {
    const s = await scope(context, params.slug!);
    await write(context, s.copy, "comment", "delete", params.commentId!);
    return null;
  }
);

// Sub-items: edge has parent links, so these are real.
const subItems = (children: ReturnType<typeof toItem>[]) => {
  const distribution: Record<string, string[]> = {
    backlog: [],
    unstarted: [],
    started: [],
    completed: [],
    cancelled: [],
  };
  for (const child of children) if (child.state__group) (distribution[child.state__group] ??= []).push(child.id);
  return { sub_issues: children, state_distribution: distribution };
};

const SUB_ITEMS = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/sub-issues";
route("GET", SUB_ITEMS, async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  return subItems((await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.parent_id = ?`, params.issueId!)).map(toItem));
});

/**
 * "Add existing work item" as sub-items: { sub_issue_ids }. Each becomes a child of this one; the
 * server refuses work items of other projects and loops (apps/edge sync/model.ts). Answers with
 * just the added items, which the screen appends to the list it has.
 */
route("POST", SUB_ITEMS, async (request, context, { slug, projectId, issueId }) => {
  const ids = bodyOf(request.body).sub_issue_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new EdgeHttpError(400, { error: "Choose work items to add." });
  const s = await scope(context, slug!);
  const unique = [...new Set(ids.map(String))];
  const found = await Promise.all(
    unique.map((id) => one(s.copy, "SELECT id FROM work_items WHERE id = ? AND project_id = ?", id, projectId))
  );
  if (found.some((row) => !row))
    throw new EdgeHttpError(400, { error: "Only work items of this project can be added as sub-items." });
  for (const id of unique)
    // oxlint-disable-next-line no-await-in-loop -- one write at a time, so a refusal stops the rest
    await write(context, s.copy, "work_item", "update", id, { parent_id: issueId });
  const marks = unique.map(() => "?").join(", ");
  return subItems((await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.id IN (${marks})`, ...unique)).map(toItem));
});

// Relations
// One stored row per pair (see apps/edge workspace schema v16): "A blocked_by B" reads on B as
// "blocking A"; duplicate and relates_to read the same from both sides.

type TRelationType = "blocking" | "blocked_by" | "duplicate" | "relates_to";
const RELATION_TYPES: readonly TRelationType[] = ["blocking", "blocked_by", "duplicate", "relates_to"];
const I = "/api/workspaces/:slug/projects/:projectId/issues/:issueId";

/** The stored row for "this item <type> other". */
const storedRelation = (itemId: string, otherId: string, type: TRelationType) =>
  type === "blocking"
    ? { work_item_id: otherId, related_id: itemId, relation_type: "blocked_by" }
    : { work_item_id: itemId, related_id: otherId, relation_type: type };

route("GET", `${I}/issue-relation`, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const relations = await rows(
    s.copy,
    "SELECT * FROM work_item_relations WHERE work_item_id = ? OR related_id = ? ORDER BY created_at, id",
    issueId,
    issueId
  );
  const out = Object.fromEntries(RELATION_TYPES.map((type) => [type, [] as ReturnType<typeof toItem>[]]));
  const found = await Promise.all(
    relations.map(async (relation) => {
      const mine = relation.work_item_id === issueId;
      const type =
        relation.relation_type === "blocked_by" ? (mine ? "blocked_by" : "blocking") : relation.relation_type;
      const other = await one(
        s.copy,
        `${WORK_ITEM_SELECT} WHERE w.id = ?`,
        mine ? relation.related_id : relation.work_item_id
      );
      return { type: String(type), other };
    })
  );
  // A related work item in a project this person cannot see is left out.
  for (const { type, other } of found) if (other) out[type]?.push(toItem(other));
  return out;
});

/**
 * Every "blocked by" relation touching a project's work items, keyed by work item: what blocks it
 * and what it blocks. The board's blocker badges read this once for all cards, in two queries,
 * instead of one relation read per card (and every card again after any edit).
 */
route("GET", "/api/workspaces/:slug/projects/:projectId/blockers", async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const relations = await rows(
    s.copy,
    `SELECT r.work_item_id, r.related_id FROM work_item_relations r
       WHERE r.relation_type = 'blocked_by'
         AND (r.work_item_id IN (SELECT id FROM work_items WHERE project_id = ?)
           OR r.related_id IN (SELECT id FROM work_items WHERE project_id = ?))`,
    projectId,
    projectId
  );
  const ids = [...new Set(relations.flatMap((r) => [String(r.work_item_id), String(r.related_id)]))];
  if (ids.length === 0) return {};
  // ponytail: one IN list; past SQLite's variable limit (32k) it would need chunking.
  const items = new Map(
    (await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.id IN (${ids.map(() => "?").join(", ")})`, ...ids)).map(
      (row) => [String(row.id), toItem(row)] as const
    )
  );
  const out: Record<string, { blocked_by: ReturnType<typeof toItem>[]; blocking: ReturnType<typeof toItem>[] }> = {};
  const entry = (id: string) => (out[id] ??= { blocked_by: [], blocking: [] });
  for (const relation of relations) {
    const blockedId = String(relation.work_item_id);
    const blockerId = String(relation.related_id);
    // A work item in a project this person cannot see is left out, as above.
    const blocker = items.get(blockerId);
    const blocked = items.get(blockedId);
    if (blocker) entry(blockedId).blocked_by.push(blocker);
    if (blocked) entry(blockerId).blocking.push(blocked);
  }
  return out;
});

route("POST", `${I}/issue-relation`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const type = body.relation_type as TRelationType;
  if (!RELATION_TYPES.includes(type)) throw new EdgeHttpError(400, { relation_type: ["Choose a relation type."] });
  const others = (Array.isArray(body.issues) ? body.issues : []).map(String).filter((id) => id !== issueId);
  for (const otherId of others) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time, so a refusal names the right work item
    await write(
      context,
      s.copy,
      "work_item_relation",
      "create",
      context.newId(),
      storedRelation(issueId!, otherId, type)
    );
  }
  const items = await Promise.all(others.map((otherId) => one(s.copy, `${WORK_ITEM_SELECT} WHERE w.id = ?`, otherId)));
  return items.filter((item) => item !== undefined).map(toItem);
});

route("POST", `${I}/remove-relation`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const type = body.relation_type as TRelationType;
  const otherId = String(body.related_issue ?? "");
  const stored = storedRelation(issueId!, otherId, type);
  const symmetric = type === "duplicate" || type === "relates_to";
  const relation = await one(
    s.copy,
    `SELECT id FROM work_item_relations WHERE relation_type = ? AND
     ((work_item_id = ? AND related_id = ?) OR (? AND work_item_id = ? AND related_id = ?))`,
    stored.relation_type,
    stored.work_item_id,
    stored.related_id,
    symmetric ? 1 : 0,
    stored.related_id,
    stored.work_item_id
  );
  if (!relation) return notFound("relation");
  await write(context, s.copy, "work_item_relation", "delete", String(relation.id));
  return null;
});

// Links and attachments

const toLink = (row: TRow) => ({
  id: String(row.id),
  title: String(row.title ?? ""),
  url: String(row.url),
  issue_id: String(row.work_item_id),
  created_by_id: String(row.created_by),
  created_at: iso(row.created_at),
  metadata: {},
});

const linkRow = async (s: TScope, linkId: string) => {
  const row = await one(s.copy, "SELECT * FROM work_item_links WHERE id = ?", linkId);
  return row ?? notFound("link");
};

route("GET", `${I}/issue-links`, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  return (
    await rows(s.copy, "SELECT * FROM work_item_links WHERE work_item_id = ? ORDER BY created_at, id", issueId)
  ).map(toLink);
});

route("POST", `${I}/issue-links`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const id = context.newId();
  await write(context, s.copy, "work_item_link", "create", id, {
    work_item_id: issueId,
    url: body.url,
    ...(typeof body.title === "string" ? { title: body.title } : {}),
  });
  return toLink(await linkRow(s, id));
});

route("PATCH", `${I}/issue-links/:linkId`, async (request, context, { slug, linkId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const fields = Object.fromEntries(Object.entries(body).filter(([key]) => key === "url" || key === "title"));
  if (Object.keys(fields).length > 0) await write(context, s.copy, "work_item_link", "update", linkId!, fields);
  return toLink(await linkRow(s, linkId!));
});

route("DELETE", `${I}/issue-links/:linkId`, async (_r, context, { slug, linkId }) => {
  const s = await scope(context, slug!);
  await linkRow(s, linkId!);
  await write(context, s.copy, "work_item_link", "delete", linkId!);
  return null;
});

const ATTACHMENTS = "/api/assets/v2/workspaces/:slug/projects/:projectId/issues/:issueId/attachments";

const toAttachment = (row: TRow, slug: string) => ({
  id: String(row.id),
  attributes: { name: String(row.name), size: Number(row.size) },
  // Served by the app's own server after a membership check (apps/edge: GET files/open).
  asset_url: `/api/workspaces/${encodeURIComponent(slug)}/files/open?key=${encodeURIComponent(String(row.file_key))}`,
  issue_id: String(row.work_item_id),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
});

route("GET", ATTACHMENTS, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  return (
    await rows(s.copy, "SELECT * FROM work_item_attachments WHERE work_item_id = ? ORDER BY created_at, id", issueId)
  ).map((row) => toAttachment(row, slug!));
});

/** Records a file the app's server already stored (the attachment service uploads first on edge). */
route("POST", ATTACHMENTS, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  if (typeof body.file_key !== "string") throw new EdgeHttpError(400, { error: "Upload the file first." });
  const id = context.newId();
  await write(context, s.copy, "work_item_attachment", "create", id, {
    work_item_id: issueId,
    file_key: body.file_key,
    name: body.name,
    size: body.size,
    content_type: typeof body.type === "string" && body.type ? body.type : "application/octet-stream",
  });
  const row = await one(s.copy, "SELECT * FROM work_item_attachments WHERE id = ?", id);
  return row ? toAttachment(row, slug!) : notFound("attachment");
});

route("DELETE", `${ATTACHMENTS}/:attachmentId`, async (_r, context, { slug, attachmentId }) => {
  const s = await scope(context, slug!);
  if (!(await one(s.copy, "SELECT id FROM work_item_attachments WHERE id = ?", attachmentId))) {
    return notFound("attachment");
  }
  await write(context, s.copy, "work_item_attachment", "delete", attachmentId!);
  return null;
});

// Images inside documents
// On edge the editor uploads straight to the app's own server (FileService). These calls only
// report or change upload status, so they are acknowledged; the files are kept (apps/edge:
// EDITOR_FOLDER), and a copied document can share its images.

const ASSETS = "/api/assets/v2/workspaces/:slug";
route("PATCH", `${ASSETS}/:assetId`, () => null);
route("PATCH", `${ASSETS}/projects/:projectId/:assetId`, () => null);
route("POST", `${ASSETS}/:entityId/bulk`, () => null);
route("POST", `${ASSETS}/projects/:projectId/:entityId/bulk`, () => null);
route("GET", `${ASSETS}/check/:assetId`, () => ({ exists: true }));
route("POST", `${ASSETS}/restore/:assetId`, () => null);
route("DELETE", `${ASSETS}/:assetId`, () => null);
route("POST", `${ASSETS}/duplicate-assets/:assetId`, (_r, _c, { assetId }) => ({ asset_id: assetId }));

// Reactions
// Emoji reactions on work items and their comments: one per person and emoji, removed only by
// that person (apps/edge: sync/model.ts, "reaction").

const toReaction = (row: TRow, workspaceId: string) => ({
  id: String(row.id),
  actor: String(row.user_id),
  issue: String(row.work_item_id),
  comment: row.comment_id === null ? undefined : String(row.comment_id),
  reaction: String(row.reaction),
  workspace: workspaceId,
  project: String(row.project_id),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  // The UI shows the name from its member list; this is only its fallback.
  display_name: "",
});

async function reactionsOf(s: TScope, where: string, id: string) {
  const list = await rows(s.copy, `SELECT * FROM reactions WHERE ${where} ORDER BY created_at, id`, id);
  return list.map((row) => toReaction(row, s.workspace.id));
}

const addReaction = async (context: TEdgeContext, s: TScope, body: unknown, target: Record<string, unknown>) => {
  const reaction = bodyOf(body).reaction;
  if (typeof reaction !== "string" || !reaction) throw new EdgeHttpError(400, { error: "reaction_required" });
  const id = context.newId();
  await write(context, s.copy, "reaction", "create", id, { ...target, reaction });
  const row = await one(s.copy, "SELECT * FROM reactions WHERE id = ?", id);
  return row ? toReaction(row, s.workspace.id) : notFound("reaction");
};

/** Removes the signed-in person's own reaction (by emoji, not by id). */
const removeReaction = async (context: TEdgeContext, s: TScope, where: string, id: string, reaction: string) => {
  const own = await one(
    s.copy,
    `SELECT id FROM reactions WHERE ${where} AND user_id = ? AND reaction = ?`,
    id,
    s.me.id,
    decodeURIComponent(reaction)
  );
  if (!own) return notFound("reaction");
  await write(context, s.copy, "reaction", "delete", String(own.id));
  return null;
};

const ITEM_REACTIONS = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/reactions";
route("GET", ITEM_REACTIONS, async (_r, context, { slug, issueId }) =>
  reactionsOf(await scope(context, slug!), "work_item_id = ? AND comment_id IS NULL", issueId!)
);
route("POST", ITEM_REACTIONS, async (request, context, { slug, issueId }) =>
  addReaction(context, await scope(context, slug!), request.body, { work_item_id: issueId })
);
route("DELETE", `${ITEM_REACTIONS}/:reaction`, async (_r, context, { slug, issueId, reaction }) =>
  removeReaction(context, await scope(context, slug!), "work_item_id = ? AND comment_id IS NULL", issueId!, reaction!)
);

const COMMENT_REACTIONS = "/api/workspaces/:slug/projects/:projectId/comments/:commentId/reactions";
route("GET", COMMENT_REACTIONS, async (_r, context, { slug, commentId }) =>
  reactionsOf(await scope(context, slug!), "comment_id = ?", commentId!)
);
route("POST", COMMENT_REACTIONS, async (request, context, { slug, commentId }) => {
  const s = await scope(context, slug!);
  const comment = await one(s.copy, "SELECT work_item_id FROM comments WHERE id = ?", commentId);
  if (!comment) return notFound("comment");
  return addReaction(context, s, request.body, { work_item_id: comment.work_item_id, comment_id: commentId });
});
route("DELETE", `${COMMENT_REACTIONS}/:reaction`, async (_r, context, { slug, commentId, reaction }) =>
  removeReaction(context, await scope(context, slug!), "comment_id = ?", commentId!, reaction!)
);

// Subscriptions
// The same rule the server notifies by (apps/edge sync/notifications.ts): the creator, assignees
// and commenters follow a work item, then each person's own subscribe or unsubscribe wins.

const isFollowing = async (s: TScope, itemId: string) => {
  const own = await one(
    s.copy,
    "SELECT subscribed FROM work_item_subscriptions WHERE work_item_id = ? AND user_id = ?",
    itemId,
    s.me.id
  );
  if (own) return own.subscribed === 1;
  const item = await one(s.copy, "SELECT created_by, assignee_ids FROM work_items WHERE id = ?", itemId);
  if (!item) return false;
  if (item.created_by === s.me.id || String(item.assignee_ids ?? "").includes(`"${s.me.id}"`)) return true;
  return Boolean(
    await one(s.copy, "SELECT 1 FROM comments WHERE work_item_id = ? AND created_by = ?", itemId, s.me.id)
  );
};

const setFollowing = async (context: TEdgeContext, s: TScope, itemId: string, subscribed: boolean) => {
  const own = await one(
    s.copy,
    "SELECT id FROM work_item_subscriptions WHERE work_item_id = ? AND user_id = ?",
    itemId,
    s.me.id
  );
  if (own) await write(context, s.copy, "work_item_subscription", "update", String(own.id), { subscribed });
  else
    await write(context, s.copy, "work_item_subscription", "create", context.newId(), {
      work_item_id: itemId,
      subscribed,
    });
};

route("GET", `${I}/subscribe`, async (_r, context, { slug, issueId }) => ({
  subscribed: await isFollowing(await scope(context, slug!), issueId!),
}));

route("POST", `${I}/subscribe`, async (_r, context, { slug, issueId }) => {
  await setFollowing(context, await scope(context, slug!), issueId!, true);
  return { subscribed: true };
});

route("DELETE", `${I}/subscribe`, async (_r, context, { slug, issueId }) => {
  await setFollowing(context, await scope(context, slug!), issueId!, false);
  return null;
});

// Version history: kept by the server (apps/edge workspace-do.ts). Intake items are work items, and
// their history is asked for by the work item's id too.
for (const kind of ["work-items", "issues", "epics", "intake-work-items"]) {
  const VERSIONS = `/api/workspaces/:slug/projects/:projectId/${kind}/:issueId/description-versions`;
  route("GET", VERSIONS, async (_r, context, { slug, issueId }) => {
    const results = await context.api.descriptionVersions(slug!, issueId!);
    return {
      cursor: "",
      next_cursor: null,
      next_page_results: false,
      page_count: results.length,
      prev_cursor: null,
      prev_page_results: false,
      results,
      total_pages: 1,
      total_results: results.length,
    };
  });
  route("GET", `${VERSIONS}/:versionId`, (_r, context, { slug, issueId, versionId }) =>
    context.api.descriptionVersion(slug!, issueId!, versionId!)
  );
}
