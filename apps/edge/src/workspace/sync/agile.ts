// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The agile configuration and its custom project roles.
//
// Project roles: a project admin may put project members (not admins, not guests) into custom
// roles, each granting a set of capabilities. A member in a role may only make the changes
// their role grants, in every part of the project. Admins, guests and
// members in no role are not affected. Reading is always allowed ("view_work" is in every role).

import { workspaceRoleGrants } from "./pro-rules";
import type { TSqlLike } from "@incursion/edge-sync";
import { ROLE } from "../permissions";
import { one, projectRole, Rejection } from "./rows";
import type { TEntity, TOperation, TRow } from "./types";
import { InvalidField, type TParser } from "./validate";

export const CAPABILITIES = [
  "view_work",
  "create_work",
  "edit_work",
  "delete_work",
  "comment",
  "vote",
  "plan_sprints",
  "manage_wiki",
  "view_reports",
  "export",
  "configure",
] as const;
export type TCapability = (typeof CAPABILITIES)[number];

export const KINDS = ["story", "task", "issue", "epic"] as const;
const PRIORITY_LEVELS = ["urgent", "high", "medium", "low", "none"] as const;
const FIELD_TYPES = ["text", "multiline", "richtext", "date", "url", "number", "checkbox", "select"] as const;
const OPTION_ID = /^[a-z][a-z0-9_]{0,39}$/;

type TOption = { id: string; name: string; level?: string; type?: string; options?: string[] };
type TRole = { id: string; name: string; permissions: string[]; members: string[] };

const isName = (value: unknown, max = 80): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

const parsed = <T>(value: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
};

/**
 * A list of named options ({id, name}), at most `max`, with different ids, stored as JSON.
 * `extra` checks and keeps the other keys an option kind has (a priority's level, a field's type).
 */
const optionList =
  (
    max: number,
    extra: (item: Record<string, unknown>, bad: (reason: string) => never) => object = () => ({})
  ): TParser =>
  (value, field) => {
    const bad = (reason: string): never => {
      throw new InvalidField(field, reason);
    };
    if (!Array.isArray(value) || value.length > max) bad(`must be a list of at most ${max}`);
    const ids = new Set<string>();
    const out = (value as unknown[]).map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      if (typeof item.id !== "string" || !OPTION_ID.test(item.id)) bad("each needs an id like in_review");
      if (ids.has(String(item.id))) bad("identifiers must be different");
      ids.add(String(item.id));
      if (!isName(item.name)) bad("each needs a name of up to 80 characters");
      return Object.assign({ id: item.id, name: item.name }, extra(item, bad));
    });
    return JSON.stringify(out);
  };

export const namedOptions = (max: number) => optionList(max);

export const priorityOptions = optionList(30, (item, bad) => {
  if (!PRIORITY_LEVELS.includes(item.level as (typeof PRIORITY_LEVELS)[number])) bad("each needs a native level");
  return { level: item.level };
});

export const customFields = optionList(30, (item, bad) => {
  if (!FIELD_TYPES.includes(item.type as (typeof FIELD_TYPES)[number])) bad("each needs a supported type");
  const options = item.options ?? [];
  if (!Array.isArray(options) || options.length > 30 || !options.every((o) => isName(o))) {
    bad("options must be at most 30 names of up to 80 characters");
  }
  if (item.type === "select") {
    if ((options as string[]).length === 0 || new Set(options as string[]).size !== (options as string[]).length) {
      bad("a choice property needs 1-30 different options");
    }
    return { type: item.type, options };
  }
  if ((options as string[]).length > 0) bad("only choice properties have options");
  return { type: item.type };
});

/** Keeps every existing id; for custom fields also its type and options (data stays valid). */
const checkKept = (field: string, before: TOption[], after: TOption[], strict: boolean) => {
  const next = new Map(after.map((option) => [option.id, option]));
  for (const old of before) {
    const now = next.get(old.id);
    const options = new Set(now?.options ?? []);
    if (!now || (strict && (now.type !== old.type || !(old.options ?? []).every((o) => options.has(o))))) {
      throw new InvalidField(field, "keep existing identifiers, types and options");
    }
  }
};

/** Cross-checks for a configuration change, against the stored one and the project's data. */
export const checkConfiguration = (sql: TSqlLike, projectId: string, fields: TRow, existing: TRow | undefined) => {
  const merged = { ...existing, ...fields };
  const list = (key: string) => parsed<TOption[]>(merged[key] ?? "[]", []);
  const before = (key: string) => parsed<TOption[]>(existing?.[key] ?? "[]", []);
  if ("lanes" in fields) {
    // Names already stored twice may stay until someone edits one of them.
    const old = new Map(before("lanes").map((lane) => [lane.id, lane.name]));
    const nameOf = (lane: TOption) => lane.name.trim().toLowerCase();
    const lanes = list("lanes");
    if (lanes.some((a) => a.name !== old.get(a.id) && lanes.some((b) => b.id !== a.id && nameOf(a) === nameOf(b))))
      throw new InvalidField("lanes", "names must be different");
  }
  for (const key of ["lanes", "estimation_roles", "custom_fields"]) {
    if (key in fields) checkKept(key, before(key), list(key), key === "custom_fields");
  }
  for (const key of ["severities", "priorities", "issue_types"]) {
    if (key in fields) checkKept(key, before(key), list(key), false);
  }
  const states = new Set(
    sql
      .exec("SELECT id FROM states WHERE project_id = ?", projectId)
      .toArray()
      .map((row) => String(row.id))
  );
  if ("workflows" in fields) {
    for (const [kind, ids] of Object.entries(parsed<Record<string, unknown>>(fields.workflows, {}))) {
      if (
        !KINDS.includes(kind as (typeof KINDS)[number]) ||
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 100 ||
        !ids.every((stateId) => states.has(String(stateId)))
      ) {
        throw new InvalidField("workflows", "choose project states for each classification");
      }
    }
  }
  if ("wip_limits" in fields || "lanes" in fields) {
    const lanes = new Set([...list("lanes").map((lane) => lane.id), "_unassigned"]);
    for (const [key, limit] of Object.entries(parsed<Record<string, unknown>>(merged.wip_limits ?? "{}", {}))) {
      const parts = key.split(":");
      const validKey =
        (parts.length === 1 && states.has(parts[0]!)) ||
        (parts.length === 2 && lanes.has(parts[0]!) && states.has(parts[1]!));
      if (!validKey || !Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 10_000) {
        throw new InvalidField("wip_limits", "choose configured swimlanes and states, with limits of 1-10000");
      }
    }
  }
  if ("roles" in fields) fields.roles = checkRoles(sql, projectId, fields.roles);
};

/** Roles: named, permissions from the list (always "view_work"), members are project members. */
export const checkRoles = (sql: TSqlLike, projectId: string | null, value: unknown) => {
  const bad = (reason: string): never => {
    throw new InvalidField("roles", reason);
  };
  const roles = parsed<unknown>(value, null);
  if (!Array.isArray(roles) || roles.length > 30) bad("must be a list of at most 30 roles");
  // Only active members (not admins or guests) can be given a role. A role without a
  // project is for the whole workspace (pro-rules.ts).
  const allowed = new Set(
    (projectId === null
      ? sql.exec("SELECT user_id FROM members WHERE role = ?", ROLE.MEMBER)
      : sql.exec("SELECT user_id FROM project_members WHERE project_id = ? AND role = ?", projectId, ROLE.MEMBER)
    )
      .toArray()
      .map((row) => String(row.user_id))
  );
  const ids = new Set<string>();
  const assigned = new Set<string>();
  return JSON.stringify(
    (roles as Record<string, unknown>[]).map((role) => {
      if (typeof role?.id !== "string" || !OPTION_ID.test(role.id) || ids.has(role.id)) {
        bad("each role needs a different id like reviewer");
      }
      if (!isName(role.name)) bad("each role needs a name of up to 80 characters");
      const permissions = role.permissions;
      if (!Array.isArray(permissions) || !permissions.every((p) => CAPABILITIES.includes(p as TCapability))) {
        bad("choose supported role permissions");
      }
      if (!(permissions as string[]).includes("view_work")) {
        bad("members keep viewing access; remove project membership to revoke it");
      }
      const members = role.members;
      if (
        !Array.isArray(members) ||
        new Set(members).size !== members.length ||
        !members.every((m) => typeof m === "string" && allowed.has(m) && !assigned.has(m))
      ) {
        bad("assign each active project member to at most one role; administrators keep full access");
      }
      ids.add(String(role.id));
      for (const member of members as string[]) assigned.add(member);
      return {
        id: role.id,
        name: role.name,
        permissions: [...new Set(permissions as string[])].toSorted(),
        members,
      };
    })
  );
};

// The role check

/**
 * The capabilities an operation needs:
 * - project settings, members, states, labels and the configuration: "configure";
 * - comments: "comment"; cycles and moving work in or out of them: "plan_sprints";
 * - creating work items: "create_work"; deleting anything: "delete_work";
 * - any other change: "edit_work".
 * Notifications belong to the person, not the project, and need none.
 */
export const capabilitiesFor = (
  op: Pick<TOperation, "type" | "entity">,
  fields: Record<string, unknown>
): TCapability[] => {
  const settings: TEntity[] = ["project", "project_member", "state", "label", "agile_config"];
  if (settings.includes(op.entity)) return ["configure"];
  if (op.entity === "notification") return [];
  if (op.entity === "comment") return ["comment"];
  if (op.entity === "cycle") return ["plan_sprints"];
  if (op.entity === "vote") return ["vote"];
  if (op.entity === "agile_snapshot") return ["view_reports"];
  if (op.entity === "agile_item") {
    // Other agile changes are edits.
    const keys = Object.keys(fields).filter((key) => key !== "version");
    const orders = keys.filter((key) => key.endsWith("_order"));
    if (orders.length === 0) return ["edit_work"];
    return orders.length === keys.length ? ["plan_sprints"] : ["edit_work", "plan_sprints"];
  }
  if (op.type === "delete") return ["delete_work"];
  if (op.entity === "work_item" && op.type === "create") {
    return "cycle_id" in fields ? ["create_work", "plan_sprints"] : ["create_work"];
  }
  if (op.entity === "work_item" && "cycle_id" in fields) {
    const others = Object.keys(fields).some((key) => key !== "cycle_id");
    return others ? ["edit_work", "plan_sprints"] : ["plan_sprints"];
  }
  return ["edit_work"];
};

/** The custom role a person holds in a project, if any (admins and guests never hold one). */
export const projectRoleGrants = (sql: TSqlLike, userId: string, projectId: string): Set<string> | null => {
  if (projectRole(sql, userId, projectId) !== ROLE.MEMBER) return null;
  const config = one(sql, "SELECT roles FROM agile_configs WHERE project_id = ?", projectId);
  const role = parsed<TRole[]>(config?.roles ?? "[]", []).find((r) => r.members.includes(userId));
  // A role given in the project wins over one for the whole workspace.
  return role ? new Set(role.permissions) : workspaceRoleGrants(sql, userId);
};

/** Refuses the operation when the actor's custom role does not grant what it needs. */
export const checkProjectRole = (
  sql: TSqlLike,
  actorId: string,
  projectId: string,
  op: Pick<TOperation, "type" | "entity" | "fields">
) => {
  const grants = projectRoleGrants(sql, actorId, projectId);
  if (!grants) return;
  for (const capability of capabilitiesFor(op, op.fields)) {
    if (!grants.has("view_work") || !grants.has(capability)) {
      throw new Rejection(403, `role_forbids_${capability}`);
    }
  }
};
