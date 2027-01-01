// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The MCP tools: what each one is called, takes and does. Reads and writes go through the same
// workspace methods as the app and REST v1, with the caller's own permissions; nothing is checked
// here that is not checked there. docs/mcp.md lists them for people.

import type { TEntity, TOpType, TRow } from "@incursion/edge-sync";
import type { TUser } from "../auth/auth-do";
import { authStub, workspaceStub } from "../auth/stub";
import type { Env } from "../env";
import type { TResult } from "../sql";
import { INTAKE_STATUS, paged, pick, type TMcpQuery } from "../workspace/mcp-queries";
import { markdownToHtml, pageUpdate, richText } from "./markdown";

/** A refusal the model should read and act on, as opposed to a fault of ours. */
export class ToolError extends Error {}

type TArgs = Record<string, unknown>;
type TContext = { env: Env; user: TUser; args: TArgs; stub: ReturnType<typeof workspaceStub> };
type TProperty = {
  type: string | string[];
  description?: string;
  enum?: readonly string[];
  items?: { type: string; properties?: Record<string, TProperty>; required?: string[] };
  minimum?: number;
  maximum?: number;
};
export type TMcpTool = {
  name: string;
  description: string;
  properties: Record<string, TProperty>;
  required: string[];
  run: (context: TContext) => Promise<TRow>;
};

// Input fields

const str = (description: string): TProperty => ({ type: "string", description });
const clearable = (description: string): TProperty => ({
  type: ["string", "null"],
  description: `${description}; null clears it`,
});
const list = (description: string): TProperty => ({ type: "array", items: { type: "string" }, description });
const bool = (description: string): TProperty => ({ type: "boolean", description });
const choice = (values: readonly string[], description: string): TProperty => ({
  type: "string",
  enum: values,
  description,
});

const PRIORITY = ["urgent", "high", "medium", "low", "none"];
const STATE_GROUP = ["backlog", "unstarted", "started", "completed", "cancelled"];
const KIND = ["story", "task", "issue", "epic"];
const MODULE_STATUS = ["backlog", "planned", "in-progress", "paused", "completed", "cancelled"];
const GOAL_STATUS = ["planned", "active", "achieved", "archived"];
const INITIATIVE_STATUS = ["planned", "active", "completed"];
const RELATION = ["blocked_by", "blocking", "duplicate", "relates_to"];

const WORKSPACE = { workspace_slug: str("Workspace slug, from list_workspaces") };
const PROJECT = { ...WORKSPACE, project_id: str("Project id or identifier such as 'WEB'") };
const ITEM = {
  ...WORKSPACE,
  work_item_id: str("Work item key such as 'WEB-42', its id, or its number together with project_id"),
  project_id: str("Project id or identifier; only needed when work_item_id is a number"),
};
const PAGING: Record<string, TProperty> = {
  limit: { type: "integer", minimum: 1, maximum: 100, description: "Results per page, 50 by default" },
  cursor: str("next_cursor from the previous page"),
};
const MARKDOWN = "Markdown (or HTML)";

const ITEM_CHANGES = {
  description: str(MARKDOWN),
  priority: choice(PRIORITY, "Priority"),
  state_id: str("State id, from list_states"),
  assignee_ids: list("User ids from list_project_members, or 'me'. Replaces the whole list"),
  label_ids: list("Label ids, from list_labels. Replaces the whole list"),
  module_ids: list("Module ids, from list_modules. Replaces the whole list"),
  cycle_id: clearable("Cycle id, from list_cycles"),
  parent_id: clearable("Parent work item (key or id), which makes this a sub-item"),
  start_date: clearable("YYYY-MM-DD"),
  target_date: clearable("Due date, YYYY-MM-DD"),
  kind: choice(KIND, "Agile type. Use 'epic' for a large piece of work that other items belong to"),
  epic_ids: list("Epics (keys or ids) this item belongs to. Replaces the whole list"),
};

const MODULE_CHANGES = {
  description: str("What the module covers, as plain text"),
  status: choice(MODULE_STATUS, "Status"),
  lead_id: clearable("User id of the lead, or 'me'"),
  member_ids: list("User ids of the members. Replaces the whole list"),
  start_date: clearable("YYYY-MM-DD"),
  target_date: clearable("YYYY-MM-DD"),
};

const CYCLE_CHANGES = {
  description: str("Plain text"),
  start_date: clearable("YYYY-MM-DD"),
  end_date: clearable("YYYY-MM-DD"),
};

const GOAL_CHANGES = {
  description: str("Plain text"),
  status: choice(GOAL_STATUS, "Status"),
  target_date: clearable("YYYY-MM-DD"),
  work_item_ids: list("Ids of work items in this project that serve the goal. Replaces the whole list"),
};

const INITIATIVE_CHANGES = {
  description: str("Plain text"),
  status: choice(INITIATIVE_STATUS, "Status"),
  target_date: clearable("YYYY-MM-DD"),
  owner_id: clearable("User id of the owner, or 'me'"),
  module_ids: list("Ids of modules, from any project, that make up the initiative. Replaces the list"),
  epic_ids: list("Ids of epics that make up the initiative. Replaces the list"),
};

// Calls into the workspace

const unwrap = <T>(result: TResult<T>): T => {
  if (!result.ok) throw new ToolError(result.field ? `${result.code}: ${result.field}` : result.code);
  return result.value;
};

const read = async ({ stub, user }: TContext, query: TMcpQuery, args: TArgs): Promise<TRow> =>
  unwrap((await stub.mcpRead(user.id, query, args)) as TResult<TRow>);

const write = async ({ stub, user }: TContext, entity: TEntity, type: TOpType, id: string, fields: TArgs = {}) =>
  unwrap((await stub.restSubmitOp(user.id, entity, type, id, fields)) as TResult<TRow>);

/** The arguments of these names that were given. */
const given = (args: TArgs, properties: object): TArgs =>
  Object.fromEntries(Object.keys(properties).flatMap((key) => (args[key] === undefined ? [] : [[key, args[key]]])));

const archive = ({ archived }: TArgs) => (archived === undefined ? {} : { archived_at: archived ? 1 : null });

const project = async ({ stub, user, args }: TContext): Promise<TRow> =>
  unwrap((await stub.restGetProject(user.id, String(args.project_id))) as TResult<TRow>);
const projectId = async (context: TContext) => String((await project(context)).id);

const item = (context: TContext, id: unknown, brief = true) =>
  read(context, "workItem", { id, project_id: context.args.project_id, brief });
const itemId = async (context: TContext, ref = context.args.work_item_id) => String((await item(context, ref)).id);

/** Rows of a project as a small list. */
const items = (rows: TResult<TRow[]>, fields: string[]): TRow => ({
  items: unwrap(rows).map((row) => pick(Object.assign(row, { archived: row.archived_at ? true : null }), fields)),
});

const PROJECT_FIELDS = ["id", "identifier", "name", "description", "visibility", "intake_enabled", "archived"];
const projectView = (row: TRow) =>
  pick(
    {
      ...row,
      visibility: row.network === 2 ? "public" : "private",
      intake_enabled: row.inbox_view === 1 || null,
      archived: row.archived_at ? true : null,
    },
    PROJECT_FIELDS
  );
const STATE_FIELDS = ["id", "name", "state_group", "is_default", "is_triage"];
const LABEL_FIELDS = ["id", "name", "color"];
const CYCLE_FIELDS = ["id", "project_id", "name", "description", "start_date", "end_date", "archived"];
const MODULE_FIELDS = [
  "id",
  "project_id",
  "name",
  "description",
  "status",
  "lead_id",
  "member_ids",
  "start_date",
  "target_date",
  "archived",
];
const COMMENT_FIELDS = ["id", "work_item_id", "parent_id", "body_html", "created_by", "created_at", "updated_at"];
const ROLES: Record<number, string> = { 20: "admin", 15: "member", 5: "guest" };

const members = async ({ stub, user }: TContext) =>
  unwrap(await stub.listMembers(user.id)).map(({ userId, displayName, email, role }) =>
    pick({ user_id: userId, display_name: displayName, email, role: ROLES[role] }, [
      "user_id",
      "display_name",
      "email",
      "role",
    ])
  );

/** The fields of a work item that are set on the item itself; the agile ones are separate. */
const itemFields = async (context: TContext): Promise<TArgs> => {
  const { description, kind: _kind, epic_ids: _epics, ...fields } = given(context.args, { name: 0, ...ITEM_CHANGES });
  if (description !== undefined) fields.description_html = richText(String(description));
  if (typeof fields.parent_id === "string") fields.parent_id = await itemId(context, fields.parent_id);
  return fields;
};

/** Sets the type and epics, which live in the item's agile details, against their current version. */
const setAgile = async (context: TContext, id: string) => {
  const fields = given(context.args, { kind: 0, epic_ids: 0 });
  if (Object.keys(fields).length === 0) return;
  if (Array.isArray(fields.epic_ids))
    fields.epic_ids = await Promise.all(fields.epic_ids.map((ref) => itemId(context, ref)));
  const { exists, version } = await read(context, "agileVersion", { id });
  await write(context, "agile_item", exists ? "update" : "create", id, { ...fields, version });
};

const initiative = async ({ stub, user }: TContext, id: string) => {
  const found = unwrap(await stub.listInitiatives(user.id)).initiatives.find((one) => one.id === id);
  if (!found) throw new ToolError("initiative_not_found");
  return found;
};

/** Writes a page's title and body into its document, and the preview the lists and search use. */
const writePage = async (
  context: TContext,
  id: string,
  change: { title?: string; content?: string; append?: boolean }
) => {
  const { stub, user } = context;
  const { state, canEdit } = unwrap(await stub.pageContent(user.id, id));
  if (!canEdit) throw new ToolError("page_read_only");
  const current =
    change.content === undefined || change.append ? String((await read(context, "page", { id })).content_html) : "";
  const html = change.content === undefined ? current : current + markdownToHtml(change.content);
  const replaces = change.content !== undefined && !change.append;
  unwrap(await stub.savePageContent(user.id, id, pageUpdate(state, change), html || "<p></p>", replaces));
};

const tool = (
  name: string,
  description: string,
  properties: Record<string, TProperty>,
  required: string[],
  run: TMcpTool["run"]
): TMcpTool => ({ name, description, properties, required, run });

export const MCP_TOOLS: TMcpTool[] = [
  // People and workspaces
  tool("get_me", "Get the signed-in person: their user id, name and email.", {}, [], async ({ user }) => ({
    user_id: user.id,
    display_name: user.displayName,
    email: user.email,
  })),
  tool(
    "list_workspaces",
    "List the workspaces you belong to. Start here: every other tool needs a workspace slug.",
    {},
    [],
    async ({ env, user }) => ({
      workspaces: (await authStub(env).listWorkspaces(user.id)).map(({ slug, name, role }) => ({
        slug,
        name,
        role: ROLES[role],
      })),
    })
  ),
  tool(
    "get_workspace",
    "Get a workspace's name and your role in it.",
    WORKSPACE,
    ["workspace_slug"],
    async ({ stub, user }) => {
      const { workspace, role } = unwrap(await stub.info(user.id));
      return { ...workspace, role: ROLES[role] };
    }
  ),
  tool(
    "list_workspace_members",
    "List the people in a workspace with their user ids and roles.",
    WORKSPACE,
    ["workspace_slug"],
    async (context) => ({ items: await members(context) })
  ),

  // Projects
  tool(
    "list_projects",
    "List the projects you can see in a workspace, with the identifiers other tools accept.",
    WORKSPACE,
    ["workspace_slug"],
    async ({ stub, user }) => ({
      items: unwrap((await stub.restListProjects(user.id)) as TResult<TRow[]>).map(projectView),
    })
  ),
  tool("get_project", "Get one project.", PROJECT, ["workspace_slug", "project_id"], async (context) =>
    projectView(await project(context))
  ),
  tool(
    "create_project",
    "Create a project. It starts public to the workspace, with default states.",
    {
      ...WORKSPACE,
      name: str("Project name"),
      identifier: str("Prefix for its work item keys: 1-12 letters or digits, such as 'WEB'"),
      description: str("Plain text"),
    },
    ["workspace_slug", "name", "identifier"],
    async (context) => {
      const { name, identifier, description = "" } = context.args;
      const fields = { name, identifier: String(identifier).toUpperCase(), description, network: 2 };
      return projectView(await write(context, "project", "create", crypto.randomUUID(), fields));
    }
  ),
  tool(
    "update_project",
    "Rename, describe, archive or restore a project (project or workspace admins).",
    { ...PROJECT, name: str("New name"), description: str("Plain text"), archived: bool("Archive or restore it") },
    ["workspace_slug", "project_id"],
    async (context) => {
      const fields = { ...given(context.args, { name: 0, description: 0 }), ...archive(context.args) };
      return projectView(await write(context, "project", "update", await projectId(context), fields));
    }
  ),
  tool(
    "list_project_members",
    "List the people in a project. Use their user ids to assign work.",
    PROJECT,
    ["workspace_slug", "project_id"],
    async (context) => {
      const { stub, user, args } = context;
      const [rows, people] = await Promise.all([
        stub.restListProjectMembers(user.id, String(args.project_id)) as Promise<TResult<TRow[]>>,
        members(context),
      ]);
      const byId = new Map(people.map((person) => [person.user_id, person]));
      return {
        items: unwrap(rows).map((row) =>
          Object.assign({ user_id: row.user_id }, byId.get(String(row.user_id)), { role: ROLES[Number(row.role)] })
        ),
      };
    }
  ),
  tool(
    "list_states",
    "List a project's workflow states (such as Todo, In Progress, Done) with their groups.",
    PROJECT,
    ["workspace_slug", "project_id"],
    async ({ stub, user, args }) =>
      items((await stub.restListStates(user.id, String(args.project_id))) as TResult<TRow[]>, STATE_FIELDS)
  ),
  tool(
    "list_labels",
    "List a project's labels.",
    PROJECT,
    ["workspace_slug", "project_id"],
    async ({ stub, user, args }) =>
      items((await stub.restListLabels(user.id, String(args.project_id))) as TResult<TRow[]>, LABEL_FIELDS)
  ),
  tool(
    "create_label",
    "Create a label in a project (project admins).",
    { ...PROJECT, name: str("Label name"), color: str("Colour as #rrggbb") },
    ["workspace_slug", "project_id", "name"],
    async (context) => {
      const { name, color = "#6b7280" } = context.args;
      const fields = { project_id: await projectId(context), name, color };
      return pick(await write(context, "label", "create", crypto.randomUUID(), fields), LABEL_FIELDS);
    }
  ),

  // Work items
  tool(
    "list_work_items",
    "Find work items (issues, tasks, stories, epics): search by text or key, or filter. Covers every project you are in unless project_id is given. For 'my work' use assignee_id 'me'. Newest change first; descriptions are left out, use get_work_item for those.",
    {
      ...WORKSPACE,
      project_id: str("Only this project: id or identifier such as 'WEB'"),
      search: str("Text in the title or description, or a key such as 'WEB-42'"),
      assignee_id: str("User id, 'me', or 'none' for unassigned"),
      created_by: str("User id of the creator, or 'me'"),
      state_group: choice(STATE_GROUP, "Kind of state, the same in every project"),
      state_id: str("One exact state, from list_states"),
      priority: choice(PRIORITY, "Priority"),
      label_id: str("Label id"),
      cycle_id: str("Cycle id"),
      module_id: str("Module id"),
      parent_id: str("Only sub-items of this work item (key or id)"),
      kind: choice(KIND, "Agile type; 'epic' lists epics"),
      epic_id: str("Only items in this epic (key or id)"),
      updated_since: str("ISO date or time"),
      include_archived: bool("Also return archived items"),
      ...PAGING,
    },
    ["workspace_slug"],
    async (context) => read(context, "workItems", context.args)
  ),
  tool(
    "get_work_item",
    "Get one work item with its description, sub-items, relations, links, attachments and checklist.",
    ITEM,
    ["workspace_slug", "work_item_id"],
    async (context) => item(context, context.args.work_item_id, false)
  ),
  tool(
    "create_work_item",
    "Create a work item (issue, task, story or epic) in a project.",
    { ...PROJECT, name: str("Title"), ...ITEM_CHANGES },
    ["workspace_slug", "project_id", "name"],
    async (context) => {
      const fields = { project_id: await projectId(context), ...(await itemFields(context)) };
      const id = crypto.randomUUID();
      await write(context, "work_item", "create", id, fields);
      try {
        await setAgile(context, id);
      } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        const { key } = await item(context, id);
        throw new ToolError(`${String(key)} was created, but its kind and epics were not set: ${error.message}`);
      }
      return item(context, id);
    }
  ),
  tool(
    "update_work_item",
    "Change a work item: title, description, state, priority, assignees, labels, dates, cycle, modules, parent, type or epics. Only the fields given change.",
    { ...ITEM, name: str("Title"), ...ITEM_CHANGES, archived: bool("Archive or restore it") },
    ["workspace_slug", "work_item_id"],
    async (context) => {
      const id = await itemId(context);
      const fields = { ...(await itemFields(context)), ...archive(context.args) };
      if (Object.keys(fields).length > 0) await write(context, "work_item", "update", id, fields);
      await setAgile(context, id);
      return item(context, id);
    }
  ),
  tool(
    "delete_work_item",
    "Delete a work item for good (its creator or a project admin). To hide it instead, update it with archived.",
    ITEM,
    ["workspace_slug", "work_item_id"],
    async (context) => write(context, "work_item", "delete", await itemId(context))
  ),
  tool(
    "create_relation",
    "Relate two work items, for example WEB-1 is blocked_by WEB-2.",
    {
      ...ITEM,
      type: choice(RELATION, "How work_item_id relates to related_id"),
      related_id: str("The other work item (key or id)"),
    },
    ["workspace_slug", "work_item_id", "type", "related_id"],
    async (context) => {
      const pair = [await itemId(context), await itemId(context, context.args.related_id)];
      // "blocking" is stored as blocked_by from the other side.
      const blocking = context.args.type === "blocking";
      const [work_item_id, related_id] = blocking ? pair.toReversed() : pair;
      const relation_type = blocking ? "blocked_by" : context.args.type;
      const id = crypto.randomUUID();
      await write(context, "work_item_relation", "create", id, { work_item_id, related_id, relation_type });
      return { relation_id: id };
    }
  ),
  tool(
    "delete_relation",
    "Remove a relation between two work items.",
    { ...WORKSPACE, relation_id: str("relation_id, from get_work_item") },
    ["workspace_slug", "relation_id"],
    async (context) => write(context, "work_item_relation", "delete", String(context.args.relation_id))
  ),
  tool(
    "create_link",
    "Attach a web link to a work item, such as a pull request or a design.",
    { ...ITEM, url: str("http or https address"), title: str("Text to show") },
    ["workspace_slug", "work_item_id", "url"],
    async (context) => {
      const fields = { work_item_id: await itemId(context), ...given(context.args, { url: 0, title: 0 }) };
      return pick(await write(context, "work_item_link", "create", crypto.randomUUID(), fields), [
        "id",
        "title",
        "url",
      ]);
    }
  ),
  tool(
    "delete_link",
    "Remove a web link from a work item.",
    { ...WORKSPACE, link_id: str("Link id, from get_work_item") },
    ["workspace_slug", "link_id"],
    async (context) => write(context, "work_item_link", "delete", String(context.args.link_id))
  ),

  // Comments
  tool(
    "list_comments",
    "List a work item's comments, oldest first.",
    { ...ITEM, ...PAGING },
    ["workspace_slug", "work_item_id"],
    async (context) => {
      const { stub, user, args } = context;
      const { id, project_id } = await item(context, args.work_item_id);
      const rows = (await stub.restListComments(user.id, String(project_id), String(id))) as TResult<TRow[]>;
      const page = paged(unwrap(rows), args);
      return { ...page, items: page.items.map((row) => pick(row, COMMENT_FIELDS)) };
    }
  ),
  tool(
    "create_comment",
    "Comment on a work item, or reply to a comment.",
    { ...ITEM, comment: str(MARKDOWN), parent_id: str("Comment id to reply to") },
    ["workspace_slug", "work_item_id", "comment"],
    async (context) => {
      const { comment, parent_id } = context.args;
      const fields = {
        work_item_id: await itemId(context),
        body_html: richText(String(comment)),
        ...(parent_id ? { parent_id } : {}),
      };
      return pick(await write(context, "comment", "create", crypto.randomUUID(), fields), COMMENT_FIELDS);
    }
  ),
  tool(
    "update_comment",
    "Edit a comment (its author or a project admin).",
    { ...WORKSPACE, comment_id: str("Comment id, from list_comments"), comment: str(MARKDOWN) },
    ["workspace_slug", "comment_id", "comment"],
    async (context) => {
      const { comment_id, comment } = context.args;
      const fields = { body_html: richText(String(comment)) };
      return pick(await write(context, "comment", "update", String(comment_id), fields), COMMENT_FIELDS);
    }
  ),
  tool(
    "delete_comment",
    "Delete a comment (its author or a project admin).",
    { ...WORKSPACE, comment_id: str("Comment id, from list_comments") },
    ["workspace_slug", "comment_id"],
    async (context) => write(context, "comment", "delete", String(context.args.comment_id))
  ),

  // Intake
  tool(
    "list_intake_items",
    "List requests waiting in a project's intake (triage), or those already decided.",
    { ...PROJECT, status: choice(Object.keys(INTAKE_STATUS), "'pending' by default"), ...PAGING },
    ["workspace_slug", "project_id"],
    async (context) => read(context, "intakeItems", context.args)
  ),
  tool(
    "create_intake_item",
    "File a request into a project's intake for the team to triage, instead of adding it to the backlog. The project must have intake turned on.",
    { ...PROJECT, name: str("Title"), description: str(MARKDOWN), priority: choice(PRIORITY, "Priority") },
    ["workspace_slug", "project_id", "name"],
    async (context) => {
      const { stub, user } = context;
      const { id: project_id, inbox_view } = await project(context);
      if (inbox_view !== 1) throw new ToolError("intake_disabled");
      const states = unwrap((await stub.restListStates(user.id, String(project_id))) as TResult<TRow[]>);
      const triage = states.find((state) => state.is_triage === 1);
      const id = crypto.randomUUID();
      const fields = { project_id, ...(await itemFields(context)), ...(triage ? { state_id: triage.id } : {}) };
      await write(context, "work_item", "create", id, fields);
      await write(context, "intake_item", "create", crypto.randomUUID(), { work_item_id: id });
      return read(context, "intakeItem", { id });
    }
  ),
  tool(
    "update_intake_item",
    "Triage a request: accept it into the project, decline it, snooze it, mark it a duplicate, or put it back to pending.",
    {
      ...ITEM,
      status: choice(Object.keys(INTAKE_STATUS), "The decision"),
      snoozed_till: str("ISO date or time, with status 'snoozed'"),
      duplicate_to: str("The original work item (key or id), with status 'duplicate'"),
    },
    ["workspace_slug", "work_item_id", "status"],
    async (context) => {
      const { status, snoozed_till, duplicate_to } = context.args;
      const until = Date.parse(String(snoozed_till));
      if (status === "snoozed" && Number.isNaN(until)) throw new ToolError("invalid_field: snoozed_till");
      if (status === "duplicate" && !duplicate_to) throw new ToolError("invalid_field: duplicate_to");
      const id = await itemId(context);
      const { id: intakeId } = await read(context, "intakeItem", { id });
      await write(context, "intake_item", "update", String(intakeId), {
        status: INTAKE_STATUS[status as keyof typeof INTAKE_STATUS],
        snoozed_till: status === "snoozed" ? Math.floor(until / 1000) : null,
        duplicate_to: status === "duplicate" ? await itemId(context, duplicate_to) : null,
      });
      return read(context, "intakeItem", { id });
    }
  ),

  // Cycles and modules
  tool(
    "list_cycles",
    "List a project's cycles (sprints).",
    PROJECT,
    ["workspace_slug", "project_id"],
    async ({ stub, user, args }) =>
      items((await stub.restListCycles(user.id, String(args.project_id))) as TResult<TRow[]>, CYCLE_FIELDS)
  ),
  tool(
    "create_cycle",
    "Create a cycle (sprint). Add work to it with update_work_item.",
    { ...PROJECT, name: str("Cycle name"), ...CYCLE_CHANGES },
    ["workspace_slug", "project_id", "name"],
    async (context) => {
      const fields = { project_id: await projectId(context), ...given(context.args, { name: 0, ...CYCLE_CHANGES }) };
      return pick(await write(context, "cycle", "create", crypto.randomUUID(), fields), CYCLE_FIELDS);
    }
  ),
  tool(
    "update_cycle",
    "Change a cycle's name, description or dates, or archive a finished one.",
    {
      ...WORKSPACE,
      cycle_id: str("Cycle id, from list_cycles"),
      name: str("New name"),
      ...CYCLE_CHANGES,
      archived: bool("Archive or restore it"),
    },
    ["workspace_slug", "cycle_id"],
    async (context) => {
      const fields = { ...given(context.args, { name: 0, ...CYCLE_CHANGES }), ...archive(context.args) };
      return pick(await write(context, "cycle", "update", String(context.args.cycle_id), fields), CYCLE_FIELDS);
    }
  ),
  tool(
    "list_modules",
    "List a project's modules (groups of related work with a lead and dates).",
    PROJECT,
    ["workspace_slug", "project_id"],
    async ({ stub, user, args }) =>
      items((await stub.restListModules(user.id, String(args.project_id))) as TResult<TRow[]>, MODULE_FIELDS)
  ),
  tool(
    "create_module",
    "Create a module. Add work to it with update_work_item.",
    { ...PROJECT, name: str("Module name"), ...MODULE_CHANGES },
    ["workspace_slug", "project_id", "name"],
    async (context) => {
      const fields = { project_id: await projectId(context), ...given(context.args, { name: 0, ...MODULE_CHANGES }) };
      return pick(await write(context, "module", "create", crypto.randomUUID(), fields), MODULE_FIELDS);
    }
  ),
  tool(
    "update_module",
    "Change a module's name, description, status, lead, members or dates, or archive a finished one.",
    {
      ...WORKSPACE,
      module_id: str("Module id, from list_modules"),
      name: str("New name"),
      ...MODULE_CHANGES,
      archived: bool("Archive or restore it"),
    },
    ["workspace_slug", "module_id"],
    async (context) => {
      const fields = { ...given(context.args, { name: 0, ...MODULE_CHANGES }), ...archive(context.args) };
      return pick(await write(context, "module", "update", String(context.args.module_id), fields), MODULE_FIELDS);
    }
  ),

  // Docs
  tool(
    "list_pages",
    "Find docs (pages) you can read, across the workspace or in one project. Newest change first.",
    {
      ...WORKSPACE,
      project_id: str("Only this project: id or identifier"),
      search: str("Text in the title or body"),
      ...PAGING,
    },
    ["workspace_slug"],
    async (context) => read(context, "pages", context.args)
  ),
  tool(
    "get_page",
    "Get one doc with its content as HTML.",
    { ...WORKSPACE, page_id: str("Page id, from list_pages") },
    ["workspace_slug", "page_id"],
    async (context) => read(context, "page", { id: context.args.page_id })
  ),
  tool(
    "create_page",
    "Write a new doc, in a project or standalone in the workspace.",
    {
      ...WORKSPACE,
      project_id: str("Project id or identifier; leave out for a standalone doc"),
      title: str("Title"),
      content: str("Markdown"),
      visibility: choice(
        ["public", "private"],
        "'public' (default) to everyone in the project or workspace, or only you"
      ),
      parent_id: str("Page id to nest it under"),
    },
    ["workspace_slug", "title"],
    async (context) => {
      const { project_id, title, content, visibility, parent_id } = context.args;
      const id = crypto.randomUUID();
      await write(context, "page", "create", id, {
        project_id: project_id === undefined ? null : await projectId(context),
        name: title,
        access: visibility === "private" ? 1 : 0,
        ...(parent_id ? { parent_id } : {}),
      });
      await writePage(context, id, { title: String(title), content: String(content ?? "") });
      return read(context, "page", { id });
    }
  ),
  tool(
    "update_page",
    "Rename a doc, or replace or add to its content.",
    {
      ...WORKSPACE,
      page_id: str("Page id, from list_pages"),
      title: str("New title"),
      content: str("Markdown"),
      mode: choice(
        ["replace", "append"],
        "What content does: 'append' (default) adds it at the end, 'replace' overwrites the doc"
      ),
    },
    ["workspace_slug", "page_id"],
    async (context) => {
      const { page_id, title, content, mode } = context.args;
      const id = String(page_id);
      if (title !== undefined) await write(context, "page", "update", id, { name: title });
      await writePage(context, id, {
        ...(title === undefined ? {} : { title: String(title) }),
        ...(content === undefined ? {} : { content: String(content), append: mode !== "replace" }),
      });
      return read(context, "page", { id });
    }
  ),

  // Goals
  tool(
    "list_goals",
    "List a project's goals (objectives) with their key results.",
    { ...PROJECT, ...PAGING },
    ["workspace_slug", "project_id"],
    async (context) => read(context, "goals", context.args)
  ),
  tool(
    "create_goal",
    "Create a goal (objective) in a project.",
    { ...PROJECT, title: str("Title"), ...GOAL_CHANGES },
    ["workspace_slug", "project_id", "title"],
    async (context) => {
      const id = crypto.randomUUID();
      const fields = { project_id: await projectId(context), ...given(context.args, { title: 0, ...GOAL_CHANGES }) };
      return pick(await write(context, "goal", "create", id, fields), ["id", "title", "status", "target_date"]);
    }
  ),
  tool(
    "update_goal",
    "Change a goal (its creator or a project admin).",
    { ...WORKSPACE, goal_id: str("Goal id, from list_goals"), title: str("New title"), ...GOAL_CHANGES },
    ["workspace_slug", "goal_id"],
    async (context) => {
      const fields = given(context.args, { title: 0, ...GOAL_CHANGES });
      const row = await write(context, "goal", "update", String(context.args.goal_id), fields);
      return pick(row, ["id", "title", "status", "target_date"]);
    }
  ),

  // Initiatives
  tool(
    "list_initiatives",
    "List the workspace's initiatives (large efforts across projects) with progress and latest health.",
    WORKSPACE,
    ["workspace_slug"],
    async ({ stub, user }) => ({
      items: unwrap(await stub.listInitiatives(user.id)).initiatives.map((one) =>
        pick({ ...one, completed_items: one.done, total_items: one.total, health: one.latest_update?.health }, [
          "id",
          "name",
          "status",
          "target_date",
          "owner_id",
          "completed_items",
          "total_items",
          "health",
        ])
      ),
    })
  ),
  tool(
    "get_initiative",
    "Get one initiative with its modules, epics, milestones and status updates.",
    { ...WORKSPACE, initiative_id: str("Initiative id, from list_initiatives") },
    ["workspace_slug", "initiative_id"],
    async (context) => {
      const id = String(context.args.initiative_id);
      const { done, total, milestones, ...rest } = await initiative(context, id);
      const updates = unwrap(await context.stub.initiativeUpdates(context.user.id, id));
      return {
        ...pick(rest, ["id", "name", "description", "status", "target_date", "owner_id", "module_ids", "epic_ids"]),
        completed_items: done,
        total_items: total,
        milestones: (milestones ?? []).map((milestone) => Object.assign(milestone, { done: milestone.done === 1 })),
        updates: updates.map((update) => pick(update, ["id", "health", "body", "author", "created_at"])),
      };
    }
  ),
  tool(
    "create_initiative",
    "Create an initiative: a large effort made of modules and epics from any project.",
    { ...WORKSPACE, name: str("Name"), ...INITIATIVE_CHANGES },
    ["workspace_slug", "name"],
    async ({ stub, user, args }) =>
      unwrap(await stub.saveInitiative(user.id, null, given(args, { name: 0, ...INITIATIVE_CHANGES })))
  ),
  tool(
    "update_initiative",
    "Change an initiative. Only the fields given change.",
    { ...WORKSPACE, initiative_id: str("Initiative id"), name: str("New name"), ...INITIATIVE_CHANGES },
    ["workspace_slug", "initiative_id"],
    async ({ stub, user, args }) =>
      unwrap(
        await stub.saveInitiative(user.id, String(args.initiative_id), given(args, { name: 0, ...INITIATIVE_CHANGES }))
      )
  ),
  tool(
    "create_initiative_update",
    "Post a status update on an initiative: its health and what changed.",
    {
      ...WORKSPACE,
      initiative_id: str("Initiative id"),
      health: choice(["on_track", "at_risk", "off_track"], "How it is going"),
      body: str("What changed, as plain text"),
    },
    ["workspace_slug", "initiative_id", "health"],
    async ({ stub, user, args }) =>
      unwrap(await stub.postInitiativeUpdate(user.id, String(args.initiative_id), given(args, { health: 0, body: 0 })))
  ),
  tool(
    "create_milestone",
    "Add a milestone to an initiative.",
    { ...WORKSPACE, initiative_id: str("Initiative id"), name: str("Name"), target_date: clearable("YYYY-MM-DD") },
    ["workspace_slug", "initiative_id", "name"],
    async ({ stub, user, args }) =>
      unwrap(
        await stub.saveMilestone(user.id, String(args.initiative_id), null, given(args, { name: 0, target_date: 0 }))
      )
  ),
  tool(
    "update_milestone",
    "Rename or move an initiative's milestone, or mark it done.",
    {
      ...WORKSPACE,
      initiative_id: str("Initiative id"),
      milestone_id: str("Milestone id, from get_initiative"),
      name: str("New name"),
      target_date: clearable("YYYY-MM-DD"),
      done: bool("Whether it has been reached"),
    },
    ["workspace_slug", "initiative_id", "milestone_id"],
    async ({ stub, user, args }) => {
      const fields = given(args, { name: 0, target_date: 0, done: 0 });
      return unwrap(await stub.saveMilestone(user.id, String(args.initiative_id), String(args.milestone_id), fields));
    }
  ),
];
