// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What in-app notifications say outside the app, one digest per person. The AuthDO drops the kinds
// they turned off.
// - Email: a few minutes after a change, one email listing what is still unread by then.
// - Push (auth/push.ts): at once, for the notifications a change made.

import { codeHostName } from "@incursion/edge-sync";
import type { TEmailKind } from "../auth/auth-do";

/** How long after the first new notification the digest goes out, so a burst becomes one email. */
export const DIGEST_DELAY_MS = 10 * 60 * 1000;

type TNote = {
  receiver_id: string;
  field: string;
  verb: string | null;
  is_mention: number;
  new_value: string | null;
  project_id: string;
  actor_id: string;
  actor: string | null;
  identifier: string | null;
  sequence_id: number | null;
  item: string | null;
};

/** kind: the preference it falls under; null has none, so it is pushed but not emailed. */
export type TDigest = {
  userId: string;
  items: { kind: TEmailKind | null; line: string; workItem: string }[];
};

/** Unread notifications created in (after, upTo], as one digest per receiver. */
export const digestsFor = (sql: SqlStorage, after: number, upTo: number) =>
  digestsWhere(
    sql,
    "n.created_at > ? AND n.created_at <= ? AND n.read_at IS NULL AND n.archived_at IS NULL",
    after,
    upTo
  );

/** These notifications, as one digest per receiver. */
export const digestsOf = (sql: SqlStorage, notificationIds: string[]) =>
  digestsWhere(sql, "n.id IN (SELECT value FROM json_each(?))", JSON.stringify(notificationIds));

const digestsWhere = (sql: SqlStorage, where: string, ...bindings: SqlStorageValue[]): TDigest[] => {
  const notes = sql
    .exec<TNote>(
      `SELECT n.receiver_id, n.field, n.verb, n.is_mention, n.new_value, n.project_id, n.actor_id, m.display_name AS actor,
              p.identifier, w.sequence_id, w.name AS item
       FROM notifications n
       LEFT JOIN members m ON m.user_id = n.actor_id
       LEFT JOIN projects p ON p.id = n.project_id
       LEFT JOIN work_items w ON w.id = n.work_item_id
       WHERE ${where}
       ORDER BY n.created_at, n.id`,
      ...bindings
    )
    .toArray();
  const byUser = new Map<string, TDigest>();
  for (const note of notes) {
    const who = note.actor || codeHostName(note.actor_id) || "Someone";
    const workItem = `${note.identifier ?? "?"}-${note.sequence_id ?? "?"}`;
    const what = `${workItem} ${note.item ?? ""}`.trim();
    let kind: TEmailKind | null;
    let line: string;
    if (note.is_mention === 1) {
      kind = "mention";
      line = `${who} mentioned you in ${note.field === "comment" ? "a comment on " : ""}${what}`;
    } else if (note.field === "assignees") {
      kind = "property_change";
      line = `${who} assigned you ${what}`;
    } else if (note.field === "state") {
      const group = sql
        .exec<{ state_group: string }>(
          "SELECT state_group FROM states WHERE project_id = ? AND name = ?",
          note.project_id,
          note.new_value
        )
        .toArray()[0]?.state_group;
      kind = group === "completed" ? "issue_completed" : "state_change";
      line = `${who} moved ${what} to ${note.new_value ?? "another state"}`;
    } else if (note.field === "sla") {
      kind = "property_change";
      line = `${what} ${note.verb === "breached" ? "missed its SLA" : "is at risk of missing its SLA"} (${note.new_value ?? ""})`;
    } else if (note.field === "comment") {
      kind = "comment";
      line = `${who} commented on ${what}${note.new_value ? `: "${note.new_value}"` : ""}`;
    } else if (note.field === "intake_request") {
      kind = null;
      line = `${who} filed a request: ${what}`;
    } else if (note.field === "agent") {
      kind = null;
      line =
        note.verb === "waiting"
          ? `The agent needs your approval on ${what}`
          : `The agent ${note.verb === "done" ? "finished" : "stopped before it finished"} on ${what}`;
    } else if (note.field === "automation") {
      kind = null;
      line = `${note.new_value ?? "Automation"}: ${what}`;
    } else continue;
    const digest = byUser.get(note.receiver_id) ?? { userId: note.receiver_id, items: [] };
    digest.items.push({ kind, line, workItem });
    byUser.set(note.receiver_id, digest);
  }
  return [...byUser.values()];
};
