/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TRow } from "@incursion/edge-sync";
import { rows } from "./router";
import type { ILocalCopy } from "./local-copy";

export type TSearchOperator = {
  key: "is" | "assignee" | "creator" | "priority" | "label" | "state" | "due" | "has";
  value: string;
  negated: boolean;
};

const KNOWN_KEYS = new Set<string>([
  "is",
  "assignee",
  "assigned",
  "creator",
  "author",
  "priority",
  "label",
  "labels",
  "state",
  "status",
  "due",
  "has",
]);

const normalizeKey = (raw: string): TSearchOperator["key"] | null => {
  const k = raw.toLowerCase();
  if (k === "assigned") return "assignee";
  if (k === "author") return "creator";
  if (k === "labels") return "label";
  if (k === "status") return "state";
  return KNOWN_KEYS.has(k) ? (k as TSearchOperator["key"]) : null;
};

/** Splits a search string into plain text terms + structured operators (e.g. is:open assignee:me due:week). */
export const parseSearchOperators = (
  raw: string
): { text: string; operators: TSearchOperator[]; hasOperators: boolean; includesArchived: boolean } => {
  const operators: TSearchOperator[] = [];
  const textParts: string[] = [];
  const tokenRegex = /(-?[a-zA-Z]+:"[^"]+"|-?[a-zA-Z]+:'[^']+'|\S+)/g;

  for (const match of raw.matchAll(tokenRegex)) {
    const token = match[0];
    const colon = token.indexOf(":");
    if (colon > 0) {
      const negated = token.startsWith("-");
      const rawKey = token.slice(negated ? 1 : 0, colon);
      const key = normalizeKey(rawKey);
      let val = token.slice(colon + 1);
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && val.trim()) {
        operators.push({ key, value: val.trim(), negated });
        continue;
      }
    }
    textParts.push(token);
  }

  const includesArchived = operators.some(
    (op) => op.key === "is" && !op.negated && op.value.toLowerCase() === "archived"
  );
  return {
    text: textParts.join(" ").trim(),
    operators,
    hasOperators: operators.length > 0,
    includesArchived,
  };
};

export type TSearchOperatorContext = {
  currentUserId: string;
  today: string;
  statesById: Map<string, { name: string; state_group: string }>;
  labelsById: Map<string, { name: string }>;
  members: { userId: string; displayName: string; email?: string }[];
};

const addDays = (isoDay: string, days: number) =>
  new Date(Date.parse(`${isoDay}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const parseIdList = (raw: unknown): string[] => {
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const parsed = JSON.parse(String(raw ?? "[]")) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const matchMemberIds = (token: string, ctx: TSearchOperatorContext): Set<string> => {
  const low = token.toLowerCase().replace(/^@/, "");
  if (low === "me") return new Set([ctx.currentUserId]);
  const out = new Set<string>();
  for (const m of ctx.members) {
    if (
      m.userId === token ||
      m.displayName.toLowerCase().includes(low) ||
      (m.email ?? "").toLowerCase().split("@")[0]?.includes(low)
    ) {
      out.add(m.userId);
    }
  }
  return out;
};

const evaluateOperator = (row: TRow, op: TSearchOperator, ctx: TSearchOperatorContext): boolean => {
  const values = op.value
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  if (values.length === 0) return true;

  const state = ctx.statesById.get(String(row.state_id ?? ""));
  const group = (state?.state_group ?? "backlog").toLowerCase();
  const stateName = (state?.name ?? "").toLowerCase();
  const isArchived = row.archived_at !== null && row.archived_at !== undefined;
  const assignees = parseIdList(row.assignee_ids);
  const labels = parseIdList(row.label_ids);
  const targetDay = typeof row.target_date === "string" && row.target_date ? row.target_date.slice(0, 10) : null;

  switch (op.key) {
    case "is":
      return values.some((v) => {
        if (v === "open") return !isArchived && group !== "completed" && group !== "cancelled";
        if (v === "closed") return group === "completed" || group === "cancelled";
        if (v === "done" || v === "completed") return group === "completed";
        if (v === "cancelled" || v === "canceled") return group === "cancelled";
        if (v === "archived") return isArchived;
        return group === v;
      });

    case "priority":
      return values.includes(String(row.priority ?? "none").toLowerCase());

    case "assignee":
      return values.some((v) => {
        if (v === "none" || v === "unassigned") return assignees.length === 0;
        const matched = matchMemberIds(v, ctx);
        return assignees.some((id) => matched.has(id));
      });

    case "creator":
      return values.some((v) => matchMemberIds(v, ctx).has(String(row.created_by ?? "")));

    case "label":
      return values.some((v) => {
        if (v === "none") return labels.length === 0;
        return labels.some((lid) => {
          const name = ctx.labelsById.get(lid)?.name.toLowerCase() ?? "";
          return lid.toLowerCase() === v || name === v || (v.length >= 2 && name.includes(v));
        });
      });

    case "state":
      return values.some((v) => stateName === v || stateName.includes(v) || group === v);

    case "due":
      return values.some((v) => {
        if (v === "none") return !targetDay;
        if (!targetDay) return false;
        if (v === "overdue") return targetDay < ctx.today && group !== "completed" && group !== "cancelled";
        if (v === "today") return targetDay === ctx.today;
        if (v === "tomorrow") return targetDay === addDays(ctx.today, 1);
        if (v === "week") return targetDay >= ctx.today && targetDay <= addDays(ctx.today, 7);
        if (v === "month") return targetDay >= ctx.today && targetDay <= addDays(ctx.today, 30);
        return targetDay === v;
      });

    case "has":
      return values.some((v) => {
        if (v === "assignee" || v === "assignees") return assignees.length > 0;
        if (v === "label" || v === "labels") return labels.length > 0;
        if (v === "due" || v === "date") return Boolean(targetDay);
        if (v === "cycle") return Boolean(row.cycle_id);
        if (v === "module") return parseIdList(row.module_ids).length > 0;
        if (v === "parent") return Boolean(row.parent_id);
        return false;
      });
  }
};

/** Whether a work item fits every operator in a search, such as is:done or -label:bug. */
export const matchesSearchOperators = (row: TRow, operators: TSearchOperator[], ctx: TSearchOperatorContext): boolean =>
  operators.every((op) => {
    const matched = evaluateOperator(row, op, ctx);
    return op.negated ? !matched : matched;
  });

export const loadOperatorContext = async (
  copy: ILocalCopy,
  currentUserId: string,
  members: { userId: string; displayName: string; email?: string }[]
): Promise<TSearchOperatorContext> => {
  const [states, labels] = await Promise.all([
    rows(copy, "SELECT id, name, state_group FROM states"),
    rows(copy, "SELECT id, name FROM labels"),
  ]);
  return {
    currentUserId,
    today: new Date().toISOString().slice(0, 10),
    statesById: new Map(
      states.map((s) => [String(s.id), { name: String(s.name), state_group: String(s.state_group) }])
    ),
    labelsById: new Map(labels.map((l) => [String(l.id), { name: String(l.name) }])),
    members,
  };
};
