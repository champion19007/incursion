/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Rows of the synced copy (snake_case, 0/1 flags, JSON id lists, seconds) to the shapes the
// existing UI expects, and the UI's request bodies back to sync operation fields.

import { parseSlaHours, type TRow } from "@incursion/edge-sync";
import type { TLogoProps } from "@incursion/types";

/** Seconds since the epoch to an ISO string. */
export const iso = (seconds: unknown): string => new Date(Number(seconds) * 1000).toISOString();
/** A stored time as an ISO date, or null when there is none. */
export const isoOrNull = (seconds: unknown) => (seconds === null || seconds === undefined ? null : iso(seconds));
const ids = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/** favorite: whether this person favourited the thing. */
export type TMapContext = { workspaceId: string; favorite?: boolean };

/** What a project shows until someone picks an icon for it. */
export const DEFAULT_PROJECT_LOGO = { in_use: "icon", icon: { name: "folder", color: "#6d7b8a" } } as const;

/** A project's chosen icon, or the plain folder when none was chosen. */
export const projectLogo = (json: unknown): TLogoProps => {
  try {
    const logo = JSON.parse(String(json ?? "{}")) as TLogoProps;
    if (logo?.in_use) return logo;
  } catch {
    // Not readable: the folder.
  }
  return DEFAULT_PROJECT_LOGO;
};

/** A stored project in the shape the screens read. */
export const toProject = (
  row: TRow,
  context: TMapContext & {
    memberRole: number | null;
    memberIds: string[];
    defaultStateId: string | null;
    nextSequence: number;
    intakeCount?: number;
    /** Where the person dragged it in their sidebar; null when they are not in the project. */
    sortOrder?: number | null;
  }
) => ({
  id: String(row.id),
  name: String(row.name),
  identifier: String(row.identifier),
  description: String(row.description ?? ""),
  network: Number(row.network),
  guest_view_all_features: Boolean(row.guest_view_all_features),
  archived_at: isoOrNull(row.archived_at),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  workspace: context.workspaceId,
  sort_order: context.sortOrder ?? null,
  logo_props: projectLogo(row.logo_props),
  member_role: context.memberRole,
  is_member: context.memberRole !== null,
  members: context.memberIds,
  // Features not on edge yet are switched off, which hides them in the project's navigation.
  cycle_view: row.cycle_view === undefined ? true : Boolean(row.cycle_view),
  // Modules are retired: off everywhere, whatever the project saved. Objectives link epics instead.
  module_view: false,
  issue_views_view: row.issue_views_view === undefined ? true : Boolean(row.issue_views_view),
  // Optional modules, off unless the project switched them on.
  agile_view: Boolean(row.agile_view),
  planning_view: Boolean(row.planning_view),
  boards_view: Boolean(row.boards_view),
  costs_view: Boolean(row.costs_view),
  page_view: row.page_view === undefined ? true : Boolean(row.page_view),
  inbox_view: Boolean(row.inbox_view),
  is_time_tracking_enabled: false,
  is_issue_type_enabled: false,
  is_favorite: Boolean(context.favorite),
  // Someone who left the project no longer leads it or gets its new work.
  project_lead: context.memberIds.find((id) => id === row.project_lead) ?? null,
  default_assignee: context.memberIds.find((id) => id === row.default_assignee) ?? null,
  default_state: context.defaultStateId,
  estimate: row.estimate ? String(row.estimate) : null,
  due_soon_days: Number(row.due_soon_days ?? 0),
  sla_hours: parseSlaHours(row.sla_hours),
  intake_count: context.intakeCount ?? 0,
  archive_in: Number(row.archive_in ?? 0),
  close_in: Number(row.close_in ?? 0),
  close_state: row.close_state ? String(row.close_state) : null,
  timezone: "UTC",
  next_work_item_sequence: context.nextSequence,
  cover_image_url: null,
});

/** A stored state in the shape the screens read. */
export const toState = (row: TRow, context: TMapContext) => ({
  id: String(row.id),
  name: String(row.name),
  color: String(row.color),
  // Triage is a flag on edge; the screens show it as its own group.
  group: row.is_triage === 1 ? "triage" : String(row.state_group),
  default: Boolean(row.is_default),
  description: String(row.description ?? ""),
  project_id: String(row.project_id),
  workspace_id: context.workspaceId,
  sequence: Number(row.sort_order),
  order: Number(row.sort_order),
  workflow: String(row.workflow ?? "Default"),
});

/** A stored label in the shape the screens read. */
export const toLabel = (row: TRow, context: TMapContext) => ({
  id: String(row.id),
  name: String(row.name),
  color: String(row.color),
  project_id: String(row.project_id),
  workspace_id: context.workspaceId,
  parent: null,
  sort_order: Number(row.sort_order),
});

/** A stored section in the shape the screens read. */
export const toSection = (row: TRow, context: TMapContext) => ({
  id: String(row.id),
  name: String(row.name),
  project_id: String(row.project_id),
  workspace_id: context.workspaceId,
  sort_order: Number(row.sort_order),
});

/** A stored work item in the shape the screens read; `extra` holds the counts kept in other tables. */
export const toWorkItem = (
  row: TRow,
  extra: {
    subIssuesCount?: number;
    subIssuesDoneCount?: number;
    stateGroup?: string | null;
    linkCount?: number;
    attachmentCount?: number;
  } = {}
) => ({
  id: String(row.id),
  sequence_id: Number(row.sequence_id),
  name: String(row.name),
  description_html: String(row.description_html ?? ""),
  sort_order: Number(row.sort_order),
  state_id: row.state_id === null ? null : String(row.state_id),
  state__group: extra.stateGroup ?? null,
  priority: String(row.priority ?? "none"),
  label_ids: ids(row.label_ids),
  assignee_ids: ids(row.assignee_ids),
  estimate_point: row.estimate_point ? String(row.estimate_point) : null,
  sla_started_at: row.sla_started_at === null || row.sla_started_at === undefined ? null : Number(row.sla_started_at),
  sub_issues_count: extra.subIssuesCount ?? 0,
  sub_issues_done_count: extra.subIssuesDoneCount ?? 0,
  // The work item page shows its Links and Attachments sections only when these are above 0.
  attachment_count: extra.attachmentCount ?? 0,
  link_count: extra.linkCount ?? 0,
  project_id: String(row.project_id),
  parent_id: row.parent_id === null || row.parent_id === undefined ? null : String(row.parent_id),
  cycle_id: row.cycle_id === null || row.cycle_id === undefined ? null : String(row.cycle_id),
  section_id: row.section_id ? String(row.section_id) : null,
  module_ids: ids(row.module_ids),
  type_id: null,
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  start_date: (row.start_date as string | null) ?? null,
  target_date: (row.target_date as string | null) ?? null,
  completed_at: null,
  archived_at: isoOrNull(row.archived_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  is_draft: false,
});

export type TWorkItem = ReturnType<typeof toWorkItem>;

/** Work-item counts by state group, as the cycle and module screens show them. */
export type TProgress = {
  total_issues: number;
  completed_issues: number;
  cancelled_issues: number;
  started_issues: number;
  unstarted_issues: number;
  backlog_issues: number;
  total_estimate_points: number;
  completed_estimate_points: number;
  backlog_estimate_points: number;
  started_estimate_points: number;
  unstarted_estimate_points: number;
  cancelled_estimate_points: number;
  /** Everyone with work in it. */
  assignee_ids: string[];
};

/** The counts for an iteration or module without work items. */
export const emptyProgress = (): TProgress => ({
  total_issues: 0,
  completed_issues: 0,
  cancelled_issues: 0,
  started_issues: 0,
  unstarted_issues: 0,
  backlog_issues: 0,
  total_estimate_points: 0,
  completed_estimate_points: 0,
  backlog_estimate_points: 0,
  started_estimate_points: 0,
  unstarted_estimate_points: 0,
  cancelled_estimate_points: 0,
  assignee_ids: [],
});

/** "Current", "upcoming", "completed" or "draft", from the dates (UTC days). */
export const cycleStatus = (start: unknown, end: unknown, today: string) => {
  if (typeof start !== "string" || typeof end !== "string") return "draft";
  if (end < today) return "completed";
  if (start > today) return "upcoming";
  return "current";
};

const dateOnly = (value: unknown) => (typeof value === "string" ? value.slice(0, 10) : null);

/** A stored iteration in the shape the screens read. */
export const toCycle = (row: TRow, context: TMapContext & { progress: TProgress; today: string }) => ({
  id: String(row.id),
  name: String(row.name),
  description: String(row.description ?? ""),
  project_id: String(row.project_id),
  workspace_id: context.workspaceId,
  start_date: dateOnly(row.start_date),
  end_date: dateOnly(row.end_date),
  status: cycleStatus(row.start_date, row.end_date, context.today),
  sort_order: Number(row.sort_order),
  archived_at: isoOrNull(row.archived_at),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  owned_by_id: String(row.created_by),
  is_favorite: Boolean(context.favorite),
  view_props: { filters: {} },
  progress: [],
  progress_snapshot: undefined,
  sub_issues: 0,
  version: 1,
  ...context.progress,
});

/** A module's stored links (modules.links, JSON) in the shape the screens read. */
export const moduleLinksOf = (row: TRow) => {
  let links: { id: string; title: string; url: string; created_by: string; created_at: number }[] = [];
  try {
    const parsed: unknown = JSON.parse(String(row.links ?? "[]"));
    if (Array.isArray(parsed)) links = parsed as typeof links;
  } catch {
    // An unreadable value shows no links.
  }
  return links.map((link) => ({
    id: link.id,
    title: link.title,
    url: link.url,
    metadata: {},
    module: String(row.id),
    created_by: link.created_by,
    created_by_id: link.created_by,
    created_at: iso(link.created_at),
  }));
};

/** A stored module in the shape the screens read. */
export const toModule = (row: TRow, context: TMapContext & { progress: TProgress }) => ({
  id: String(row.id),
  name: String(row.name),
  description: String(row.description ?? ""),
  description_text: null,
  description_html: null,
  project_id: String(row.project_id),
  workspace_id: context.workspaceId,
  status: String(row.status ?? "backlog"),
  lead_id: row.lead_id === null || row.lead_id === undefined ? null : String(row.lead_id),
  member_ids: ids(row.member_ids),
  start_date: dateOnly(row.start_date),
  target_date: dateOnly(row.target_date),
  sort_order: Number(row.sort_order),
  archived_at: isoOrNull(row.archived_at),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  is_favorite: Boolean(context.favorite),
  link_module: moduleLinksOf(row),
  view_props: { filters: {} },
  sub_issues: 0,
  ...context.progress,
});

const jsonObjectOf = (value: unknown): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** A stored view in the shape the screens read. */
export const toView = (row: TRow, context: TMapContext) => ({
  id: String(row.id),
  name: String(row.name),
  description: String(row.description ?? ""),
  access: Number(row.access ?? 1),
  project: String(row.project_id),
  project_id: String(row.project_id),
  workspace: context.workspaceId,
  rich_filters: jsonObjectOf(row.rich_filters),
  display_filters: jsonObjectOf(row.display_filters),
  display_properties: jsonObjectOf(row.display_properties),
  query: {},
  query_data: {},
  sort_order: Number(row.sort_order),
  logo_props: jsonObjectOf(row.logo_props),
  is_locked: false,
  is_favorite: Boolean(context.favorite),
  owned_by: String(row.created_by),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
});

export const VIEW_FIELDS = {
  name: "name",
  description: "description",
  access: "access",
  rich_filters: "rich_filters",
  display_filters: "display_filters",
  display_properties: "display_properties",
  sort_order: "sort_order",
  logo_props: "logo_props",
};

const stripHtml = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** A stored comment in the shape the screens read. */
export const toComment = (
  row: TRow,
  context: TMapContext & { actor?: { id: string; display_name: string } | undefined; reactions?: unknown[] }
) => {
  const html = String(row.body_html);
  const actorId = String(row.created_by);
  const created = iso(row.created_at);
  const updated = iso(row.updated_at);
  return {
    id: String(row.id),
    workspace: context.workspaceId,
    project: String(row.project_id),
    issue: String(row.work_item_id),
    actor: actorId,
    actor_detail: {
      id: actorId,
      display_name: context.actor?.display_name ?? "",
      first_name: context.actor?.display_name ?? "",
      last_name: "",
      avatar_url: "",
      is_bot: false,
    },
    created_at: created,
    updated_at: updated,
    edited_at: updated === created ? undefined : updated,
    created_by: actorId,
    updated_by: actorId,
    comment_html: html,
    comment_stripped: stripHtml(html),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    comment_json: {},
    attachments: [],
    comment_reactions: context.reactions ?? [],
    access: "INTERNAL",
    external_id: undefined,
    external_source: undefined,
  };
};

// Request bodies to fields

/**
 * Copies the listed keys that are present, renaming where the UI and edge differ. The UI sends
 * "" for "no state" and "no parent": the state is then left to the server (the default) and
 * the parent cleared.
 */
const pick = (body: Record<string, unknown>, keys: Record<string, string>) => {
  const fields: Record<string, unknown> = {};
  for (const [from, to] of Object.entries(keys)) {
    const value = body[from];
    if (value === undefined) continue;
    if (value === "" && to === "state_id") continue;
    // An emptied reference is a cleared one.
    fields[to] = value === "" && (to.endsWith("_id") || to === "estimate_point" || to === "estimate") ? null : value;
  }
  return fields;
};

export const PROJECT_FIELDS = {
  name: "name",
  identifier: "identifier",
  description: "description",
  network: "network",
  guest_view_all_features: "guest_view_all_features",
  cycle_view: "cycle_view",
  module_view: "module_view",
  issue_views_view: "issue_views_view",
  agile_view: "agile_view",
  planning_view: "planning_view",
  boards_view: "boards_view",
  costs_view: "costs_view",
  estimate: "estimate",
  inbox_view: "inbox_view",
  page_view: "page_view",
  due_soon_days: "due_soon_days",
  sla_hours: "sla_hours",
  project_lead: "project_lead",
  default_assignee: "default_assignee",
  logo_props: "logo_props",
  archive_in: "archive_in",
  close_in: "close_in",
  close_state: "close_state",
};
export const STATE_FIELDS = {
  name: "name",
  color: "color",
  group: "state_group",
  description: "description",
  sequence: "sort_order",
  default: "is_default",
  workflow: "workflow",
};
export const LABEL_FIELDS = { name: "name", color: "color", sort_order: "sort_order" };
export const SECTION_FIELDS = { name: "name", sort_order: "sort_order" };
export const WORK_ITEM_FIELDS = {
  name: "name",
  description_html: "description_html",
  state_id: "state_id",
  priority: "priority",
  assignee_ids: "assignee_ids",
  label_ids: "label_ids",
  parent_id: "parent_id",
  start_date: "start_date",
  target_date: "target_date",
  sort_order: "sort_order",
  cycle_id: "cycle_id",
  section_id: "section_id",
  module_ids: "module_ids",
  estimate_point: "estimate_point",
};
export const CYCLE_FIELDS = {
  name: "name",
  description: "description",
  start_date: "start_date",
  end_date: "end_date",
  sort_order: "sort_order",
};
export const MODULE_FIELDS = {
  name: "name",
  description: "description",
  status: "status",
  lead_id: "lead_id",
  member_ids: "member_ids",
  start_date: "start_date",
  target_date: "target_date",
  sort_order: "sort_order",
};
export const AUTOMATION_RULE_FIELDS = {
  name: "name",
  enabled: "enabled",
  trigger: "trigger",
  conditions: "conditions",
  actions: "actions",
};

const parseJson = <T>(val: unknown, fallback: T): T => {
  if (typeof val !== "string") return val && typeof val === "object" ? (val as T) : fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
};

/** A stored automation in the shape the screens read. */
export const toAutomationRule = (row: TRow) => ({
  id: String(row.id),
  project_id: String(row.project_id),
  name: String(row.name),
  enabled: Boolean(row.enabled),
  trigger: parseJson<Record<string, unknown>>(row.trigger, {}),
  conditions: parseJson<unknown[]>(row.conditions, []),
  actions: parseJson<unknown[]>(row.actions, []),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
});

/**
 * The supported fields of a request body, plus the names of the ones edge cannot store yet
 * (so a request that only touches those can be refused instead of silently dropped).
 */
export const toFields = (body: unknown, keys: Record<string, string>, ignored: string[] = []) => {
  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const fields = pick(input, keys);
  const unsupported = Object.keys(input).filter((key) => !(key in keys) && !ignored.includes(key));
  return { fields, unsupported };
};
