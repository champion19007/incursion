// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Small helpers shared by the data model (model.ts) and the feature rules (features.ts): reading
// rows and roles, refusing an operation, and the shape prepare() returns.

import { TABLE, type TSqlLike } from "@incursion/edge-sync";
import { canSeeView, isRole, type TDenied, type TRole } from "../permissions";
import type { TEntity, TRow } from "./types";
import type { TParser } from "./validate";

export class Rejection extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code
  ) {
    super(message);
  }
}

export const reject = (denied: TDenied | null) => {
  if (denied) throw new Rejection(denied.status, denied.code);
};

/** Client-writable fields per entity. `createOnly` fields cannot change afterwards. */
export type TFieldSpec = { parse: TParser; required?: boolean; createOnly?: boolean };

export type TPrepared = {
  /** Fields to commit, in storage form, including server-assigned ones. */
  fields: TRow;
  projectId: string | null;
  ownerId: string | null;
  /** Users whose visible data changes shape and who must reload a snapshot. */
  resync: string[];
  /**
   * Changes the server makes as a consequence, committed in the same transaction: updates by
   * default, or server-written rows (`type: "create"`). `ownerId` is the row's owner for
   * visibility (a work item's creator), as in the operation log.
   */
  followUps?: {
    type?: "create" | "update" | "delete";
    entity: TEntity;
    entityId: string;
    fields: TRow;
    ownerId?: string;
    /** The project it is logged under, when not the operation's own (a transfer writes in two). */
    projectId?: string | null;
  }[];
};

export const one = (sql: TSqlLike, query: string, ...bindings: unknown[]): TRow | undefined =>
  sql.exec(query, ...bindings).toArray()[0];

export const rowOf = (sql: TSqlLike, entity: TEntity, entityId: string) =>
  one(sql, `SELECT * FROM ${TABLE[entity]} WHERE id = ?`, entityId);

/** The highest work-item number the project ever gave, deleted items included (migration 62). */
export const lastItemNumber = (sql: TSqlLike, projectId: string) =>
  Number(one(sql, "SELECT last FROM item_numbers WHERE project_id = ?", projectId)?.last ?? 0);

export const workspaceRole = (sql: TSqlLike, userId: string): TRole | null => {
  const role = one(sql, "SELECT role FROM members WHERE user_id = ?", userId)?.role;
  return isRole(role) ? role : null;
};

export const projectRole = (sql: TSqlLike, userId: string, projectId: string): TRole | null => {
  const role = one(
    sql,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    userId
  )?.role;
  return isRole(role) ? role : null;
};

/** The UTC date of a time in seconds, as YYYY-MM-DD. */
export const utcDate = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** What a private doc's owner shared with this person: "view", "edit", or null. */
export const pageShare = (page: TRow | undefined, userId: string): "view" | "edit" | null => {
  try {
    const access = (JSON.parse(String(page?.shared_with ?? "{}")) as Record<string, unknown>)[userId];
    return access === "view" || access === "edit" ? access : null;
  } catch {
    return null;
  }
};

/** Role and visibility context for a doc: project role when inside a project, workspace role when standalone. */
export const pageActorAccess = (
  sql: TSqlLike,
  userId: string,
  page: TRow
): { projectId: string | null; role: TRole; guestViewAll: boolean } | null => {
  const projectId = page.project_id ? String(page.project_id) : null;
  if (projectId === null) {
    const ws = workspaceRole(sql, userId);
    return ws === null ? null : { projectId: null, role: ws, guestViewAll: false };
  }
  const project = rowOf(sql, "project", projectId);
  const pr = projectRole(sql, userId, projectId);
  return project && pr !== null ? { projectId, role: pr, guestViewAll: project.guest_view_all_features === 1 } : null;
};

export const canSeePage = (sql: TSqlLike, userId: string, page: TRow): boolean => {
  const access = pageActorAccess(sql, userId, page);
  if (!access) return false;
  return canSeeView(
    access.role,
    access.guestViewAll,
    page.access === 0,
    page.owned_by === userId || !!pageShare(page, userId)
  );
};
