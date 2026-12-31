// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Incursion Pro rules a change must pass: SLAs need the plan, a move into a state with an approval step
// needs an approver, and a role made for the whole workspace holds in every project. What the plan
// includes is copied here from the Pro service (workspace-do.ts setProFeatures), so a change never waits.

import type { TOperation, TSqlLike } from "@incursion/edge-sync";
import type { TProFeature } from "../../pro";
import { ROLE } from "../permissions";
import { projectRole, Rejection, workspaceRole } from "./rows";

export type TWorkspaceRole = { id: string; name: string; permissions: string[]; members: string[] };
/** Who may move a work item into each state that has an approval step: state id to people's ids. */
export type TApprovals = Record<string, string[]>;

const read = <T>(sql: TSqlLike, key: string, fallback: T): T => {
  const row = sql.exec("SELECT value FROM pro_settings WHERE key = ?", key).toArray()[0];
  return row ? (JSON.parse(String(row.value)) as T) : fallback;
};

export const writeSetting = (sql: TSqlLike, key: string, value: string) => {
  sql.exec(
    "INSERT INTO pro_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value
  );
};

export const PRO_FEATURES = "pro_features";
export const PRO_ROLES = "pro_roles";
export const PRO_APPROVALS = "pro_approvals";

export const includes = (sql: TSqlLike, feature: TProFeature) =>
  read<string[]>(sql, PRO_FEATURES, []).includes(feature);
export const workspaceRoles = (sql: TSqlLike) => read<TWorkspaceRole[]>(sql, PRO_ROLES, []);
export const approvals = (sql: TSqlLike) => read<TApprovals>(sql, PRO_APPROVALS, {});

/** What a person's workspace-wide role lets them do, if they hold one and the plan includes it. */
export const workspaceRoleGrants = (sql: TSqlLike, userId: string): Set<string> | null => {
  const role = includes(sql, "workspace_roles") && workspaceRoles(sql).find((one) => one.members.includes(userId));
  return role ? new Set(role.permissions) : null;
};

export const checkProRules = (sql: TSqlLike, actorId: string, projectId: string | null, op: TOperation) => {
  if (op.entity === "project" && "sla_hours" in op.fields && !includes(sql, "sla")) {
    // Clearing the hours is always allowed.
    const hours = op.fields.sla_hours;
    if (JSON.stringify(typeof hours === "string" ? JSON.parse(hours) : (hours ?? {})) !== "{}")
      throw new Rejection(402, "license_required");
  }
  if (op.entity !== "work_item" || typeof op.fields.state_id !== "string" || !projectId) return;
  const approvers = approvals(sql)[op.fields.state_id];
  if (!approvers?.length || approvers.includes(actorId) || !includes(sql, "approvals")) return;
  if (workspaceRole(sql, actorId) === ROLE.ADMIN || projectRole(sql, actorId, projectId) === ROLE.ADMIN) return;
  if (op.type === "update") {
    const now = sql.exec("SELECT state_id FROM work_items WHERE id = ?", op.entityId).toArray()[0];
    if (now?.state_id === op.fields.state_id) return;
  }
  throw new Rejection(403, "approval_required");
};
