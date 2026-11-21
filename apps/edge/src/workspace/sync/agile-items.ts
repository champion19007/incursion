// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Agile work items, their history and votes, from Django's app/serializers/agile.py
// (AgileItemInput, validate_attributes) and app/views/agile.py (AgileItemEndpoint,
// AgileVoteEndpoint, reorder).
//
// - agile_item: a work item's agile details. Its id is the work item's id, so there is at most
//   one. Project admins and members change any work item's details (Django has no creator rule
//   here). Each change names the version it was made against; reordering does not.
// - agile_change: the history, written by the server with each change, never by clients.
// - vote: one per person and work item; people remove only their own.

import type { TSqlLike } from "@plane/edge-sync";
import { canAddPlanningItem, ROLE } from "../permissions";
import { KINDS } from "./agile";
import { one, projectRole, reject, Rejection, rowOf, type TFieldSpec, type TPrepared } from "./rows";
import type { TOperation, TRow } from "./types";
import { finite, flag, id, idList, integer, InvalidField, jsonObject, nullable, oneOf, text } from "./validate";

export const SEVERITIES = ["wishlist", "minor", "normal", "important", "critical"] as const;
export const ORDER_FIELDS = ["backlog_order", "sprint_order", "kanban_order"];

export const AGILE_ITEM_FIELDS: Record<"agile_item" | "agile_change" | "vote", Record<string, TFieldSpec>> = {
  agile_item: {
    // The version the change was made against; not needed when only the order changes.
    version: { parse: integer(0, 1_000_000_000) },
    kind: { parse: oneOf(...KINDS) },
    issue_type: { parse: text(0, 40) },
    severity: { parse: text(1, 40) },
    priority: { parse: text(0, 40) },
    blocked_note: { parse: text(0, 5000) },
    client_requirement: { parse: flag },
    team_requirement: { parse: flag },
    is_iocaine: { parse: flag },
    lane: { parse: text(0, 40) },
    role_points: { parse: jsonObject(20_000) },
    attributes: { parse: jsonObject(300_000) },
    epic_ids: { parse: idList(50) },
    backlog_order: { parse: nullable(finite) },
    sprint_order: { parse: nullable(finite) },
    kanban_order: { parse: nullable(finite) },
  },
  // Written by the server only.
  agile_change: {},
  vote: {
    work_item_id: { parse: id, required: true, createOnly: true },
  },
};

const parsed = <T>(value: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
};

type TOption = { id: string; name: string; level?: string; type?: string; options?: string[] };

const known = (options: TOption[], value: unknown) => options.some((option) => option.id === value);

const configOf = (sql: TSqlLike, projectId: string) => {
  const row = one(sql, "SELECT * FROM agile_configs WHERE project_id = ?", projectId);
  const list = (key: string) => parsed<TOption[]>(row?.[key] ?? "[]", []);
  return {
    lanes: list("lanes"),
    roles: list("estimation_roles"),
    fields: list("custom_fields"),
    severities: list("severities"),
    priorities: list("priorities"),
    types: list("issue_types"),
  };
};

/** The details a work item has before it has a row (Django's item_data defaults). */
export const agileDefaults = (item: TRow) => ({
  kind: item.parent_id ? "task" : "story",
  issue_type: "",
  severity: "normal",
  priority: "",
  blocked_note: "",
  client_requirement: 0,
  team_requirement: 0,
  is_iocaine: 0,
  lane: "",
  role_points: "{}",
  attributes: "{}",
  epic_ids: "[]",
  version: 0,
});

/** Points per estimation role: null (unknown) or 0-10000 with at most two decimal places. */
const checkPoints = (value: string, roles: TOption[]) => {
  const ids = new Set(roles.map((role) => role.id));
  const out: Record<string, string | null> = {};
  for (const [key, raw] of Object.entries(parsed<Record<string, unknown>>(value, {}))) {
    if (!ids.has(key)) throw new InvalidField("role_points", "choose configured estimation disciplines");
    if (raw === null) {
      out[key] = null;
      continue;
    }
    const given = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw;
    if (typeof given !== "string" || !/^\d{1,5}(\.\d{1,2})?$/.test(given.trim()) || Number(given) > 10_000) {
      throw new InvalidField("role_points", "estimates need 0-10000 points with up to two decimal places, or null");
    }
    out[key] = given.trim();
  }
  return JSON.stringify(out);
};

const isUrl = (value: string) => {
  if (value === "") return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

/** Custom property values, checked against the configured fields (Django: validate_attributes). */
const checkAttributes = (value: string, fields: TOption[]) => {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(parsed<Record<string, unknown>>(value, {}))) {
    const field = byId.get(key);
    if (!field) throw new InvalidField("attributes", "choose configured custom properties");
    const bad = () => new InvalidField("attributes", `choose a valid value for ${field.name}`);
    if (raw === null) {
      out[key] = null;
      continue;
    }
    switch (field.type) {
      case "checkbox":
        if (typeof raw !== "boolean") throw bad();
        out[key] = raw;
        break;
      case "number": {
        const number = typeof raw === "string" ? Number(raw) : raw;
        if (typeof number !== "number" || !Number.isFinite(number) || Math.abs(number) > 1e12 || raw === "")
          throw bad();
        out[key] = String(raw).trim();
        break;
      }
      case "date":
        if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) throw bad();
        out[key] = raw;
        break;
      case "url":
        if (typeof raw !== "string" || raw.length > 2000 || !isUrl(raw.trim())) throw bad();
        out[key] = raw.trim();
        break;
      case "richtext":
        // Stored as given, like other rich text; the editor sanitises when it renders.
        if (typeof raw !== "string" || raw.length > 50_000) throw bad();
        out[key] = raw;
        break;
      default: {
        const max = field.type === "multiline" ? 10_000 : 1000;
        if (typeof raw !== "string" || raw.length > max) throw bad();
        if (field.type === "select" && !(field.options ?? []).includes(raw)) throw bad();
        out[key] = raw;
      }
    }
  }
  return JSON.stringify(out);
};

const asHistory = (key: string, value: unknown) => {
  if (["role_points", "attributes"].includes(key)) return parsed(value ?? "{}", {});
  if (key === "epic_ids") return (parsed<string[]>(value ?? "[]", []) as string[]).toSorted();
  if (["client_requirement", "team_requirement", "is_iocaine"].includes(key)) return value === 1;
  return value;
};

type TInput = {
  sql: TSqlLike;
  actorId: string;
  op: TOperation;
  fields: TRow;
  existing: TRow | undefined;
  stamp: TRow;
  nowSeconds: number;
};

export const prepareAgileItem = ({ sql, actorId, op, fields, existing, stamp, nowSeconds }: TInput): TPrepared => {
  // The row's id is the work item's id.
  const item = rowOf(sql, "work_item", op.entityId);
  if (!item) throw new Rejection(404, "work_item_not_found");
  const projectId = String(item.project_id);
  reject(canAddPlanningItem(projectRole(sql, actorId, projectId)));
  if (op.type === "delete") throw new Rejection(400, "agile_item_not_deletable");

  const before = { ...agileDefaults(item), ...existing };
  const properties = Object.keys(fields).filter((key) => key !== "version" && !ORDER_FIELDS.includes(key));
  const followUps: NonNullable<TPrepared["followUps"]> = [];
  if (op.type === "create") {
    fields.project_id = projectId;
    for (const [key, value] of Object.entries(agileDefaults(item))) if (!(key in fields)) fields[key] = value;
  }
  if (properties.length === 0) {
    // Reordering keeps the version (Django's reorder does not count as a change).
    if (op.type === "create") fields.version = 0;
    else delete fields.version;
    return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync: [] };
  }
  if (typeof fields.version !== "number") {
    throw new InvalidField("version", "is required");
  }
  if (fields.version !== Number(before.version)) throw new Rejection(409, "agile_item_changed");
  fields.version = Number(before.version) + 1;

  const config = configOf(sql, projectId);
  if ("issue_type" in fields && fields.issue_type !== "" && !known(config.types, fields.issue_type)) {
    throw new InvalidField("issue_type", "choose a configured type");
  }
  if (
    "severity" in fields &&
    !SEVERITIES.includes(fields.severity as (typeof SEVERITIES)[number]) &&
    !known(config.severities, fields.severity)
  ) {
    throw new InvalidField("severity", "choose a configured severity");
  }
  if ("priority" in fields && fields.priority !== "" && !known(config.priorities, fields.priority)) {
    throw new InvalidField("priority", "choose a configured priority");
  }
  if ("lane" in fields && fields.lane !== "" && !known(config.lanes, fields.lane)) {
    throw new InvalidField("lane", "choose a configured swimlane");
  }
  if (typeof fields.role_points === "string") fields.role_points = checkPoints(fields.role_points, config.roles);
  if (typeof fields.attributes === "string") fields.attributes = checkAttributes(fields.attributes, config.fields);

  const kind = String(fields.kind ?? before.kind);
  const epics = parsed<string[]>(fields.epic_ids ?? before.epic_ids, []);
  if (typeof fields.epic_ids === "string") {
    // New links are to epics in projects the person is an admin or member of; links that were
    // already there stay even if the person cannot see that epic (Django keeps them too).
    const already = new Set(parsed<string[]>(before.epic_ids, []));
    for (const epicId of epics.filter((value) => !already.has(value))) {
      const epic = one(sql, "SELECT project_id, kind FROM agile_items WHERE id = ?", epicId);
      const role = epic ? projectRole(sql, actorId, String(epic.project_id)) : null;
      if (epicId === op.entityId || epic?.kind !== "epic" || role === null || role < ROLE.MEMBER) {
        throw new InvalidField("epic_ids", "choose active epics in workspace projects you belong to");
      }
    }
  }
  if (kind === "epic" && epics.length > 0)
    throw new InvalidField("kind", "an epic cannot be linked beneath another epic");
  if (
    before.kind === "epic" &&
    kind !== "epic" &&
    one(
      sql,
      "SELECT 1 FROM agile_items, json_each(agile_items.epic_ids) WHERE json_each.value = ? LIMIT 1",
      op.entityId
    )
  ) {
    throw new Rejection(400, "epic_has_items");
  }

  // Stories and epics are top level: Django takes them out of their parent.
  if ((fields.kind === "story" || fields.kind === "epic") && typeof item.parent_id === "string") {
    followUps.push({
      entity: "work_item",
      entityId: op.entityId,
      fields: { parent_id: null, updated_at: nowSeconds },
      ownerId: String(item.created_by),
    });
  }
  // A named priority sets the work item's own priority to its level.
  if (typeof fields.priority === "string" && fields.priority !== "") {
    const level = config.priorities.find((option) => option.id === fields.priority)?.level;
    if (level && level !== item.priority) {
      followUps.push({
        entity: "work_item",
        entityId: op.entityId,
        fields: { priority: level, updated_at: nowSeconds },
        ownerId: String(item.created_by),
      });
    }
  }
  // The history row: what changed, before and after.
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of properties) {
    const was = asHistory(key, before[key as keyof typeof before]);
    const now = asHistory(key, fields[key]);
    if (JSON.stringify(was) !== JSON.stringify(now)) changes[key] = { before: was, after: now };
  }
  if (Object.keys(changes).length > 0) {
    followUps.push({
      type: "create",
      entity: "agile_change",
      entityId: crypto.randomUUID(),
      fields: {
        project_id: projectId,
        work_item_id: op.entityId,
        version: fields.version,
        changes: JSON.stringify(changes),
        created_by: actorId,
        created_at: nowSeconds,
        updated_at: nowSeconds,
      },
    });
  }
  return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync: [], followUps };
};

export const prepareVote = ({ sql, actorId, op, fields, existing, stamp }: TInput): TPrepared => {
  if (op.type === "update") throw new InvalidField("fields", "votes cannot change");
  const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
  const item = rowOf(sql, "work_item", workItemId);
  if (!item) throw new InvalidField("work_item_id", "must be a work item");
  const projectId = String(item.project_id);
  reject(canAddPlanningItem(projectRole(sql, actorId, projectId)));
  if (op.type === "delete") {
    // Someone else's vote does not exist for this person.
    if (existing?.user_id !== actorId) throw new Rejection(404, "vote_not_found");
    return { fields: {}, projectId, ownerId: null, resync: [] };
  }
  if (one(sql, "SELECT 1 FROM votes WHERE work_item_id = ? AND user_id = ?", workItemId, actorId)) {
    throw new Rejection(409, "already_voted");
  }
  return {
    fields: { ...fields, project_id: projectId, user_id: actorId, ...stamp },
    projectId,
    ownerId: null,
    resync: [],
  };
};
