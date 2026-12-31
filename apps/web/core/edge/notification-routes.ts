/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The inbox on the edge backend (phase 3). The copy holds only this user's notifications (the
// server sends each to its receiver alone), with the filters of Django's notification view.

import { codeHostName, type TRow } from "@plane/edge-sync";
import { iso } from "./mappers";
import { route, rows, write } from "./router";
import { bodyOf, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

const N = "/api/workspaces/:slug/users/notifications";

const ids = (value: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const NOTIFICATION_SELECT = `
  SELECT n.*, w.name AS item_name, w.sequence_id AS item_sequence, w.assignee_ids AS item_assignees,
    w.created_by AS item_creator, p.identifier AS project_identifier, s.name AS state_name, s.state_group AS state_group
  FROM notifications n
  JOIN work_items w ON w.id = n.work_item_id
  JOIN projects p ON p.id = n.project_id
  LEFT JOIN states s ON s.id = w.state_id`;

const toNotification = (row: TRow, s: TScope, names: Map<string, string>) => {
  const actor = String(row.actor_id);
  // SLA alerts come from the server itself ("system"), shown as the SLA.
  const actorName = actor === "system" ? "SLA" : (names.get(actor) ?? codeHostName(actor) ?? "");
  return {
    id: String(row.id),
    title: String(row.item_name ?? ""),
    data: {
      issue: {
        id: String(row.work_item_id),
        sequence_id: Number(row.item_sequence),
        identifier: String(row.project_identifier ?? ""),
        name: String(row.item_name ?? ""),
        state_name: String(row.state_name ?? ""),
        state_group: String(row.state_group ?? ""),
      },
      issue_activity: {
        id: String(row.id),
        actor,
        field: String(row.field),
        issue_comment: row.comment_id === null ? undefined : String(row.comment_id),
        verb: String(row.verb),
        new_value: row.new_value === null ? undefined : String(row.new_value),
        old_value: row.old_value === null ? undefined : String(row.old_value),
      },
    },
    entity_identifier: String(row.work_item_id),
    entity_name: "issue",
    message_html: undefined,
    message: undefined,
    message_stripped: undefined,
    // The inbox tells mentions apart by this sender (its Mentions tab).
    sender: row.is_mention === 1 ? "in_app:issue_activities:mentioned" : `in_app:issue_activities:${String(row.field)}`,
    receiver: String(row.receiver_id),
    triggered_by: actor,
    triggered_by_details: {
      id: actor,
      display_name: actorName,
      first_name: actorName,
      last_name: "",
      avatar_url: "",
      is_bot: actor === "system",
    },
    read_at: row.read_at === null ? undefined : iso(row.read_at),
    archived_at: row.archived_at === null ? undefined : iso(row.archived_at),
    // Shown only while the snooze lasts: once it has passed, the notification is back in the inbox.
    snoozed_till: Number(row.snoozed_till ?? 0) > Date.now() / 1000 ? iso(row.snoozed_till) : undefined,
    is_inbox_issue: false,
    is_mentioned_notification: row.is_mention === 1,
    workspace: s.workspace.id,
    project: String(row.project_id),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    created_by: actor,
    updated_by: actor,
  };
};

/** Django's list filters: archived, read, and "type" (assigned, created, subscribed). */
const matching = (list: TRow[], me: string, params: Record<string, string | undefined>) => {
  const types = String(params.type ?? "")
    .split(",")
    .filter(Boolean);
  return list.filter((row) => {
    if ((params.archived === "true") !== (row.archived_at !== null)) return false;
    if (params.read === "false" && row.read_at !== null) return false;
    if (params.read === "true" && row.read_at === null) return false;
    if (types.length === 0) return true;
    const assigned = ids(row.item_assignees).includes(me);
    const created = row.item_creator === me;
    return (
      (types.includes("assigned") && assigned) ||
      (types.includes("created") && created) ||
      (types.includes("subscribed") && !assigned && !created)
    );
  });
};

/** When it reached the inbox: a snoozed notification arrives again when its snooze ends. */
const arrivedAt = (row: TRow) => Math.max(Number(row.created_at), Number(row.snoozed_till ?? 0));
const isSnoozed = (row: TRow) => Number(row.snoozed_till ?? 0) > Date.now() / 1000;

// Where the person last left the inbox, so its number counts only what came after.
// ponytail: kept per browser; a field on the server would clear the number on every device at once.
const seenKey = (s: TScope) => `incursion:inbox-seen:${s.workspace.id}:${s.me.id}`;
const lastSeen = (s: TScope) => {
  try {
    return Number(globalThis.localStorage.getItem(seenKey(s)) ?? 0);
  } catch {
    return 0;
  }
};

const mine = async (s: TScope) =>
  rows(s.copy, `${NOTIFICATION_SELECT} WHERE n.receiver_id = ? ORDER BY n.created_at DESC, n.id`, s.me.id);

route("GET", N, async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const mentions = request.params.mentioned === "true";
  const list = matching(await mine(s), s.me.id, request.params).filter((row) => !mentions || row.is_mention === 1);
  const names = new Map((await context.api.members(slug!).catch(() => [])).map((m) => [m.userId, m.displayName]));
  // One page: the copy is local, and a person's notifications are few.
  return {
    next_cursor: undefined,
    prev_cursor: undefined,
    next_page_results: false,
    prev_page_results: false,
    total_pages: 1,
    extra_stats: undefined,
    count: list.length,
    total_count: list.length,
    results: list.map((row) => toNotification(row, s, names)),
    grouped_by: undefined,
    sub_grouped_by: undefined,
  };
});

route("GET", `${N}/unread`, async (_r, context, { slug }) => {
  const s = await scope(context, slug!);
  // A snoozed notification is not counted until it comes back.
  const unread = (await mine(s)).filter((row) => row.read_at === null && row.archived_at === null && !isSnoozed(row));
  const seen = lastSeen(s);
  return {
    total_unread_notifications_count: unread.length,
    mention_unread_notifications_count: unread.filter((row) => row.is_mention === 1).length,
    new_unread_notifications_count: unread.filter((row) => arrivedAt(row) > seen).length,
  };
});

/** The person has the inbox open: its number goes, and what they have not read stays unread. */
route("POST", `${N}/seen`, async (_r, context, { slug }) => {
  const s = await scope(context, slug!);
  const arrived = (await mine(s)).filter((row) => !isSnoozed(row)).map(arrivedAt);
  try {
    globalThis.localStorage.setItem(seenKey(s), String(Math.max(lastSeen(s), ...arrived)));
  } catch {
    // Storage blocked: the number comes back after a reload.
  }
  return { message: "Successful" };
});

const mark =
  (field: "read_at" | "archived_at", on: boolean) =>
  async (_r: unknown, context: Parameters<typeof scope>[0], params: Record<string, string>) => {
    const s = await scope(context, params.slug!);
    await write(context, s.copy, "notification", "update", params.notificationId!, {
      [field]: on ? Math.floor(Date.now() / 1000) : null,
    });
    const [row] = await rows(s.copy, `${NOTIFICATION_SELECT} WHERE n.id = ?`, params.notificationId);
    return row ? toNotification(row, s, new Map()) : null;
  };
route("POST", `${N}/:notificationId/read`, mark("read_at", true));
route("DELETE", `${N}/:notificationId/read`, mark("read_at", false));
route("POST", `${N}/:notificationId/archive`, mark("archived_at", true));
route("DELETE", `${N}/:notificationId/archive`, mark("archived_at", false));

/** Snooze: { snoozed_till: ISO time }; without it ("unsnooze"), the snooze ends. */
route("PATCH", `${N}/:notificationId`, async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const until = bodyOf(request.body).snoozed_till;
  const seconds = typeof until === "string" ? Math.floor(Date.parse(until) / 1000) : NaN;
  if (typeof until === "string" && !Number.isFinite(seconds)) {
    throw new EdgeHttpError(400, { error: "invalid_time", detail: "Choose when the notification should come back." });
  }
  await write(context, s.copy, "notification", "update", params.notificationId!, {
    snoozed_till: Number.isFinite(seconds) ? seconds : null,
  });
  const [row] = await rows(s.copy, `${NOTIFICATION_SELECT} WHERE n.id = ?`, params.notificationId);
  return row ? toNotification(row, s, new Map()) : null;
});

route("POST", `${N}/mark-all-read`, async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const unread = matching(await mine(s), s.me.id, {
    archived: body.archived === true ? "true" : "false",
    read: "false",
    type: typeof body.type === "string" && body.type !== "all" ? body.type : undefined,
  }).filter((row) => body.mentioned !== true || row.is_mention === 1);
  for (const row of unread) {
    // oxlint-disable-next-line no-await-in-loop -- each notification is its own checked operation
    await write(context, s.copy, "notification", "update", String(row.id), { read_at: Math.floor(Date.now() / 1000) });
  }
  return { message: "Successful" };
});
