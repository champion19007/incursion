// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// In-app notifications (Phase 3). When a work item changes, the server tells the people who
// follow it, as Plane's issue activity notifications do:
// - someone is assigned: the new assignee;
// - the state changes: everyone who follows the item;
// - a comment is added: everyone who follows the item.
// - someone is @mentioned in a comment or the description: that person (a "mention", which
//   Plane lists under its Mentions tab), told once per new mention.
// Followers are the creator, the assignees and earlier commenters, adjusted by each person's own
// subscribe or unsubscribe choice. The person making the change
// is never notified, and nobody is told about an item they may not see.

import { canSeeWorkItem } from "../permissions";
import { projectRole, rowOf, type TRow, type TSqlLike } from "./model";
import type { TOperation } from "./types";

export type TNotificationRow = { receiverId: string; projectId: string; fields: TRow };

const ids = (value: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/**
 * The creator, assignees and commenters; then each project member's watch level (all activity
 * adds them, none takes them out); then each person's own choice on this work item, which wins.
 */
export const followers = (sql: TSqlLike, item: TRow) => {
  const people = new Set<string>([String(item.created_by), ...ids(item.assignee_ids)]);
  for (const row of sql.exec("SELECT DISTINCT created_by FROM comments WHERE work_item_id = ?", item.id).toArray()) {
    people.add(String(row.created_by));
  }
  for (const row of sql
    .exec("SELECT user_id, watch_level FROM project_members WHERE project_id = ?", item.project_id)
    .toArray()) {
    if (row.watch_level === "all") people.add(String(row.user_id));
    if (row.watch_level === "none") people.delete(String(row.user_id));
  }
  for (const row of sql
    .exec("SELECT user_id, subscribed FROM work_item_subscriptions WHERE work_item_id = ?", item.id)
    .toArray()) {
    if (row.subscribed === 1) people.add(String(row.user_id));
    else people.delete(String(row.user_id));
  }
  return people;
};

const displayName = (sql: TSqlLike, userId: string) =>
  String(sql.exec("SELECT display_name FROM members WHERE user_id = ?", userId).toArray()[0]?.display_name ?? "");

const stateName = (sql: TSqlLike, stateId: unknown) =>
  String(sql.exec("SELECT name FROM states WHERE id = ?", stateId).toArray()[0]?.name ?? "");

/** Who an html body @mentions: Plane's <mention-component entity_name="user_mention"> tags. */
const mentionsIn = (html: unknown): Set<string> => {
  const found = new Set<string>();
  for (const [tag] of String(html ?? "").matchAll(/<mention-component\b[^>]*>/g)) {
    if (!tag.includes('entity_name="user_mention"')) continue;
    const userId = /entity_identifier="([^"]+)"/.exec(tag)?.[1];
    if (userId) found.add(userId);
  }
  return found;
};

/** Mentions in the new html that were not in the old one. */
const newMentions = (html: unknown, previous: unknown) => {
  const before = mentionsIn(previous);
  return [...mentionsIn(html)].filter((userId) => !before.has(userId));
};

const excerpt = (sql: TSqlLike, html: unknown) =>
  String(html ?? "")
    .replace(/<mention-component\b[^>]*>/gi, (tag) => {
      const userId = /entity_identifier="([^"]+)"/.exec(tag)?.[1];
      if (!userId) return "";
      const name = displayName(sql, userId);
      return name ? ` @${name} ` : "";
    })
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

/**
 * Notifications for a committed operation. Call after the operation is applied; `before` is the
 * row as it was (undefined for creates).
 */
export const notificationRows = (
  sql: TSqlLike,
  actorId: string,
  op: Pick<TOperation, "type" | "entity" | "entityId">,
  fields: TRow,
  before: TRow | undefined,
  nowSeconds: number
): TNotificationRow[] => {
  if (op.type === "delete") return [];
  const itemId =
    op.entity === "work_item"
      ? op.entityId
      : op.entity === "comment"
        ? String(fields.work_item_id ?? before?.work_item_id)
        : op.entity === "intake_item" && op.type === "create"
          ? String(fields.work_item_id ?? "")
          : null;
  if (!itemId) return [];
  const item = rowOf(sql, "work_item", itemId);
  if (!item) return [];
  const projectId = String(item.project_id);
  const project = rowOf(sql, "project", projectId);
  const guestViewAll = project?.guest_view_all_features === 1;
  const mayKnow = (userId: string) =>
    userId !== actorId && canSeeWorkItem(projectRole(sql, userId, projectId), guestViewAll, item.created_by === userId);

  const out: TNotificationRow[] = [];
  const notify = (
    receivers: Iterable<string>,
    change: {
      field: string;
      verb: string;
      new_value?: string;
      old_value?: string;
      comment_id?: string;
      mention?: boolean;
    }
  ) => {
    for (const receiverId of receivers) {
      if (!mayKnow(receiverId)) continue;
      out.push({
        receiverId,
        projectId,
        fields: {
          project_id: projectId,
          receiver_id: receiverId,
          work_item_id: itemId,
          actor_id: actorId,
          new_value: change.new_value ?? null,
          old_value: change.old_value ?? null,
          comment_id: change.comment_id ?? null,
          read_at: null,
          archived_at: null,
          field: change.field,
          verb: change.verb,
          is_mention: change.mention ? 1 : 0,
          created_by: actorId,
          created_at: nowSeconds,
          updated_at: nowSeconds,
        },
      });
    }
  };

  if (op.entity === "intake_item") {
    // A new request waits for triage: the project's admins hear about it (as in Linear's triage).
    // Their watch level "none" still applies.
    const admins = sql
      .exec(
        "SELECT user_id FROM project_members WHERE project_id = ? AND role = 20 AND watch_level != 'none'",
        projectId
      )
      .toArray()
      .map((row) => String(row.user_id));
    notify(admins, { field: "intake_request", verb: "filed", new_value: String(item.name ?? "") });
  }
  if (op.entity === "work_item" && "assignee_ids" in fields) {
    const previous = new Set(op.type === "create" ? [] : ids(before?.assignee_ids));
    for (const assignee of ids(fields.assignee_ids).filter((userId) => !previous.has(userId))) {
      notify([assignee], { field: "assignees", verb: "updated", new_value: displayName(sql, assignee) });
    }
  }
  if (
    op.entity === "work_item" &&
    op.type === "update" &&
    "state_id" in fields &&
    fields.state_id !== before?.state_id
  ) {
    notify(followers(sql, item), {
      field: "state",
      verb: "updated",
      new_value: stateName(sql, fields.state_id),
      old_value: stateName(sql, before?.state_id),
    });
  }
  if (op.entity === "work_item" && "description_html" in fields) {
    notify(newMentions(fields.description_html, before?.description_html), {
      field: "description",
      verb: "updated",
      new_value: excerpt(sql, fields.description_html),
      mention: true,
    });
  }
  if (op.entity === "comment" && "body_html" in fields) {
    // The people mentioned hear about it as a mention, not also as followers.
    const mentioned = newMentions(fields.body_html, before?.body_html);
    const comment = { field: "comment", new_value: excerpt(sql, fields.body_html), comment_id: op.entityId };
    notify(mentioned, { ...comment, verb: op.type === "create" ? "created" : "updated", mention: true });
    if (op.type === "create") {
      const recipients = new Set(followers(sql, item));
      if (typeof fields.parent_id === "string") {
        const parentComment = rowOf(sql, "comment", fields.parent_id);
        if (parentComment && typeof parentComment.created_by === "string") {
          recipients.add(parentComment.created_by);
        }
      }
      notify(
        [...recipients].filter((userId) => !mentioned.includes(userId)),
        { ...comment, verb: "created" }
      );
    }
  }
  return out;
};
