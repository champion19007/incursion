// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Automation rule engine:
// Evaluates active project automation rules when an operation is committed.
// Matches triggers, checks conditions, runs actions and logs each run. Every action is an
// ordinary operation made with the rule creator's permissions (engine.ts commits it through
// prepare()), so a rule can never do more than the admin who wrote it.

import { AUTOMATION_ACTOR } from "@incursion/edge-sync";
import { canSeeWorkItem } from "../permissions";
import { projectRole, rowOf, type TRow, type TSqlLike } from "./model";
import type { TOperation } from "./types";

export type TAutomationRuleRow = {
  id: string;
  project_id: string;
  name: string;
  enabled: number;
  trigger: string;
  conditions: string;
  actions: string;
  created_by: string;
  created_at: number;
  updated_at: number;
};

export type TAutomationContext = {
  depth: number;
  executedRules: Set<string>;
};

/** Commits one action as `actorId`; says whether the server accepted it. */
export type TCommitAction = (
  actorId: string,
  action: Pick<TOperation, "type" | "entity" | "entityId" | "fields">,
  nextContext: TAutomationContext
) => { ok: true } | { ok: false; code: string };

/** Work item fields a "set field" action may change (state, assignees and labels have their own actions). */
const SETTABLE_FIELDS = new Set(["priority", "start_date", "target_date", "estimate_point", "name"]);

const parseJson = <T>(value: unknown, fallback: T): T => {
  if (typeof value !== "string") {
    return value && typeof value === "object" ? (value as T) : fallback;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const idsOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/** Finds the work item ID relevant to this operation. */
const workItemIdOf = (op: TOperation, preparedFields: Record<string, unknown>): string | null => {
  if (op.entity === "work_item") return op.entityId;
  if (op.entity === "comment") return String(preparedFields.work_item_id ?? op.fields.work_item_id ?? "");
  if (op.entity === "intake_item") return String(preparedFields.work_item_id ?? op.fields.work_item_id ?? "");
  return null;
};

/** Evaluates whether an operation matches a rule's trigger. */
const matchesTrigger = (
  sql: TSqlLike,
  op: TOperation,
  preparedFields: Record<string, unknown>,
  rowBefore: TRow | undefined,
  triggerJson: string
): { matches: boolean; event: string } => {
  const trigger = parseJson<Record<string, unknown>>(triggerJson, {});
  const event = String(trigger.event ?? trigger.type ?? "");

  if (event === "work_item_created") {
    return { matches: op.entity === "work_item" && op.type === "create", event };
  }

  if (event === "work_item_deleted") {
    return { matches: op.entity === "work_item" && op.type === "delete", event };
  }

  if (event === "work_item_archived") {
    const matched =
      op.entity === "work_item" &&
      op.type === "update" &&
      preparedFields.archived_at !== undefined &&
      preparedFields.archived_at !== null &&
      rowBefore?.archived_at === null;
    return { matches: matched, event };
  }

  if (event === "work_item_restored") {
    const matched =
      op.entity === "work_item" &&
      op.type === "update" &&
      preparedFields.archived_at === null &&
      rowBefore?.archived_at !== null;
    return { matches: matched, event };
  }

  if (event === "intake_accepted") {
    const matched =
      op.entity === "intake_item" && op.type === "update" && preparedFields.status === 1 && rowBefore?.status !== 1;
    return { matches: matched, event };
  }

  if (event === "cycle_assigned") {
    const matched =
      op.entity === "work_item" &&
      op.type !== "delete" &&
      typeof preparedFields.cycle_id === "string" &&
      preparedFields.cycle_id !== rowBefore?.cycle_id;
    return { matches: matched, event };
  }

  if (event === "state_changed") {
    if (op.entity !== "work_item" || op.type !== "update") return { matches: false, event };
    const changed = preparedFields.state_id !== undefined && preparedFields.state_id !== rowBefore?.state_id;
    if (!changed) return { matches: false, event };

    if (trigger.from_state_id && trigger.from_state_id !== rowBefore?.state_id) {
      return { matches: false, event };
    }
    if (trigger.to_state_id && trigger.to_state_id !== preparedFields.state_id) {
      return { matches: false, event };
    }
    if (trigger.to_state_group) {
      const state = rowOf(sql, "state", String(preparedFields.state_id));
      if (state?.state_group !== trigger.to_state_group) return { matches: false, event };
    }
    return { matches: true, event };
  }

  if (event === "field_changed") {
    if (op.entity !== "work_item" || op.type !== "update") return { matches: false, event };
    const targetField = String(trigger.field ?? "");
    let changed = false;
    if (targetField === "state" || targetField === "state_id") {
      changed = preparedFields.state_id !== undefined && preparedFields.state_id !== rowBefore?.state_id;
    } else if (targetField === "assignee" || targetField === "assignees" || targetField === "assignee_ids") {
      changed = preparedFields.assignee_ids !== undefined && preparedFields.assignee_ids !== rowBefore?.assignee_ids;
    } else if (targetField === "labels" || targetField === "label_ids") {
      changed = preparedFields.label_ids !== undefined && preparedFields.label_ids !== rowBefore?.label_ids;
    } else if (targetField in preparedFields) {
      changed = preparedFields[targetField] !== rowBefore?.[targetField];
    }
    return { matches: changed, event };
  }

  if (event === "comment_added") {
    return { matches: op.entity === "comment" && op.type === "create", event };
  }

  return { matches: false, event };
};

/** Evaluates whether work item and its environment satisfy conditions. */
const evaluateConditions = (sql: TSqlLike, workItem: TRow, conditionsJson: string, nowMs: number): boolean => {
  const conditions = parseJson<Array<Record<string, unknown>>>(conditionsJson, []);
  if (!conditions.length) return true;

  for (const cond of conditions) {
    const type = String(cond.type ?? cond.condition ?? cond.field ?? "");
    const op = String(cond.operator ?? "equals");
    const expected = cond.value;

    if (type === "all_siblings_done") {
      if (!workItem.parent_id) return false;
      const siblings = sql
        .exec(
          `SELECT s.state_group FROM work_items w JOIN states s ON s.id = w.state_id WHERE w.parent_id = ?`,
          workItem.parent_id
        )
        .toArray() as Array<{ state_group: string }>;
      if (!siblings.length) return false;
      // Cancelled work is closed too: it must not keep the parent open for ever.
      if (!siblings.every((s) => s.state_group === "completed" || s.state_group === "cancelled")) return false;
      continue;
    }

    if (type === "overdue") {
      // Past its target date and still open.
      const today = new Date(nowMs).toISOString().slice(0, 10);
      const group = rowOf(sql, "state", String(workItem.state_id))?.state_group;
      const open = group !== "completed" && group !== "cancelled";
      if (!(open && typeof workItem.target_date === "string" && workItem.target_date < today)) return false;
      continue;
    }

    if (type === "open") {
      const group = rowOf(sql, "state", String(workItem.state_id))?.state_group;
      if (group === "completed" || group === "cancelled") return false;
      continue;
    }

    if (type === "has_sub_items") {
      const childCount = Number(
        one(sql, "SELECT COUNT(*) AS cnt FROM work_items WHERE parent_id = ? AND archived_at IS NULL", workItem.id)
          ?.cnt ?? 0
      );
      if (childCount === 0) return false;
      continue;
    }

    if (type === "due_within_days") {
      // Open, with a target date from today up to N days ahead.
      const days = Number(expected);
      const today = new Date(nowMs).toISOString().slice(0, 10);
      const last = new Date(nowMs + days * 86_400_000).toISOString().slice(0, 10);
      const group = rowOf(sql, "state", String(workItem.state_id))?.state_group;
      const open = group !== "completed" && group !== "cancelled";
      const date = workItem.target_date;
      if (!(Number.isFinite(days) && open && typeof date === "string" && date >= today && date <= last)) return false;
      continue;
    }

    if (type === "unassigned") {
      if (idsOf(workItem.assignee_ids).length > 0) return false;
      continue;
    }

    if (type === "label_name") {
      // A label whose name contains the text, ignoring case ("bug" matches "Bug", "UI bug").
      const ids = idsOf(workItem.label_ids);
      const needle = String(expected ?? "").toLowerCase();
      const names = ids.map((labelId) => String(rowOf(sql, "label", labelId)?.name ?? "").toLowerCase());
      if (!needle || !names.some((name) => name.includes(needle))) return false;
      continue;
    }

    if (type === "not_updated_for_days") {
      const days = Number(expected);
      if (!Number.isFinite(days) || days <= 0) return false;
      if (Number(workItem.updated_at) > nowMs / 1000 - days * 86_400) return false;
      continue;
    }

    if (type === "parent_state") {
      if (!workItem.parent_id) return false;
      const parent = sql
        .exec(
          `SELECT w.state_id, s.state_group, s.name FROM work_items w JOIN states s ON s.id = w.state_id WHERE w.id = ?`,
          workItem.parent_id
        )
        .toArray()[0] as { state_id: string; state_group: string; name: string } | undefined;
      if (!parent) return false;
      const matches = parent.state_id === expected || parent.state_group === expected || parent.name === expected;
      if (op === "!=" || op === "not_equals" ? matches : !matches) return false;
      continue;
    }

    if (type === "state" || type === "state_id" || type === "state_group") {
      const state = rowOf(sql, "state", String(workItem.state_id));
      const val = type === "state_group" ? state?.state_group : workItem.state_id;
      const stateGroupOrNameMatches = state?.state_group === expected || state?.name === expected;
      let matched = val === expected || stateGroupOrNameMatches;
      if (op === "in" && Array.isArray(cond.values ?? cond.value)) {
        const list = (cond.values ?? cond.value) as unknown[];
        matched = list.includes(val) || list.includes(state?.state_group) || list.includes(state?.name);
      }
      if (op === "!=" || op === "not_equals" ? matched : !matched) return false;
      continue;
    }

    if (type === "priority") {
      const matched =
        op === "in" && Array.isArray(cond.values ?? cond.value)
          ? ((cond.values ?? cond.value) as unknown[]).includes(workItem.priority)
          : workItem.priority === expected;
      if (op === "!=" || op === "not_equals" ? matched : !matched) return false;
      continue;
    }

    if (type === "assignee" || type === "assignees" || type === "assignee_ids") {
      const itemAssignees = idsOf(workItem.assignee_ids);
      let matched = false;
      if (op === "in" && Array.isArray(cond.values ?? cond.value)) {
        const list = (cond.values ?? cond.value) as string[];
        matched = list.some((id) => itemAssignees.includes(id));
      } else {
        matched = itemAssignees.includes(String(expected));
      }
      if (op === "!=" || op === "not_equals" ? matched : !matched) return false;
      continue;
    }

    if (type === "labels" || type === "label_ids") {
      const itemLabels = idsOf(workItem.label_ids);
      let matched = false;
      if (op === "in" && Array.isArray(cond.values ?? cond.value)) {
        const list = (cond.values ?? cond.value) as string[];
        matched = list.some((id) => itemLabels.includes(id));
      } else {
        matched = itemLabels.includes(String(expected));
      }
      if (op === "!=" || op === "not_equals" ? matched : !matched) return false;
      continue;
    }

    // Generic field comparison on work item
    const currentVal = workItem[type];
    const matched =
      op === "in" && Array.isArray(cond.values ?? cond.value)
        ? ((cond.values ?? cond.value) as unknown[]).includes(currentVal)
        : currentVal === expected;
    if (op === "!=" || op === "not_equals" ? matched : !matched) return false;
  }

  return true;
};

/** Finds a state id in the project by state_id or by state_group (e.g. 'completed'). */
const resolveStateId = (sql: TSqlLike, projectId: string, stateOrGroup: unknown): string | null => {
  if (typeof stateOrGroup !== "string") return null;
  const direct = one(sql, "SELECT id FROM states WHERE project_id = ? AND id = ?", projectId, stateOrGroup);
  if (direct) return String(direct.id);
  const byGroup = one(
    sql,
    "SELECT id FROM states WHERE project_id = ? AND state_group = ? ORDER BY is_default DESC, sort_order ASC LIMIT 1",
    projectId,
    stateOrGroup
  );
  return byGroup ? String(byGroup.id) : null;
};

const one = (sql: TSqlLike, query: string, ...params: unknown[]) => sql.exec(query, ...params).toArray()[0];

/** Times a day automations may hand work to the agent for one person, who pays for it. */
export const MAX_AGENT_REQUESTS = 25;

/** Asks for the agent, which starts once this change is saved (agent-sessions.ts). Returns why not, or null. */
const askAgent = (
  sql: TSqlLike,
  ruleId: string,
  userId: string,
  workItemId: string,
  action: Record<string, unknown>
): string | null => {
  const message = String(action.message ?? "").trim();
  if (!message || message.length > 8000) return "invalid_message";
  const now = Math.floor(Date.now() / 1000);
  sql.exec("DELETE FROM agent_requests WHERE created_at <= ?", now - 86_400);
  const asked = one(sql, "SELECT count(*) AS n FROM agent_requests WHERE user_id = ?", userId)?.n;
  if (Number(asked) >= MAX_AGENT_REQUESTS) return "too_many_today";
  sql.exec(
    `INSERT INTO agent_requests (rule_id, work_item_id, user_id, message, model, effort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ruleId,
    workItemId,
    userId,
    message,
    String(action.model ?? ""),
    String(action.effort ?? ""),
    now
  );
  return null;
};

/** The agent could not start on what a rule asked, which is known only after the run was logged. */
export const failAgentRun = (sql: TSqlLike, ruleId: string, workItemId: string, refused: string) =>
  sql.exec(
    `UPDATE automation_runs SET status = 'failed', actions_taken = ? WHERE rowid =
       (SELECT rowid FROM automation_runs WHERE rule_id = ? AND work_item_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1)`,
    JSON.stringify([{ action: "ask_agent", refused }]),
    ruleId,
    workItemId
  );

/** Runs a rule's actions as `actorId`. Returns what each action did, and whether all were accepted. */
const executeActions = (
  sql: TSqlLike,
  ruleId: string,
  actorId: string,
  projectId: string,
  workItem: TRow,
  actionsJson: string,
  commitAction: TCommitAction,
  nextContext: TAutomationContext
): { taken: unknown[]; ok: boolean } => {
  const actions = parseJson<Array<Record<string, unknown>>>(actionsJson, []);
  const taken: unknown[] = [];
  let ok = true;
  const run = (
    summary: Record<string, unknown>,
    action: Pick<TOperation, "type" | "entity" | "entityId" | "fields">
  ) => {
    const result = commitAction(actorId, action, nextContext);
    taken.push(result.ok ? summary : { ...summary, refused: result.code });
    if (!result.ok) ok = false;
  };
  const updateItem = (itemId: string, fields: Record<string, unknown>, summary: Record<string, unknown>) =>
    run(summary, { type: "update", entity: "work_item", entityId: itemId, fields });

  for (const action of actions) {
    const actionType = String(action.action ?? action.type ?? "");
    const target = String(action.target ?? "self");
    const targetId =
      target === "parent" ? (workItem.parent_id ? String(workItem.parent_id) : null) : String(workItem.id);

    if (actionType === "set_parent_state") {
      if (!workItem.parent_id) continue;
      const stateId = resolveStateId(
        sql,
        projectId,
        action.state_id ?? action.state_group ?? action.value ?? "completed"
      );
      if (stateId) {
        updateItem(
          String(workItem.parent_id),
          { state_id: stateId },
          {
            action: "set_parent_state",
            parent_id: workItem.parent_id,
            state_id: stateId,
          }
        );
      }
      continue;
    }
    if (!targetId) continue;

    if (actionType === "set_field" || actionType === "set_state" || actionType === "set_priority") {
      const field =
        actionType === "set_state"
          ? "state_id"
          : actionType === "set_priority"
            ? "priority"
            : String(action.field ?? "");
      if (field === "state_id" || field === "state") {
        const stateId = resolveStateId(sql, projectId, action.state_id ?? action.value);
        if (stateId)
          updateItem(
            targetId,
            { state_id: stateId },
            { action: "set_field", target: targetId, field: "state_id", value: stateId }
          );
      } else if (SETTABLE_FIELDS.has(field)) {
        updateItem(
          targetId,
          { [field]: action.value },
          { action: "set_field", target: targetId, field, value: action.value }
        );
      } else {
        taken.push({ action: "set_field", field, refused: "field_not_settable" });
        ok = false;
      }
      continue;
    }

    if (actionType === "add_comment") {
      const text = String(action.comment ?? action.body ?? action.body_html ?? "");
      // The comment parser sanitises the html, as it does for a person's comment.
      const bodyHtml = action.body_html ? String(action.body_html) : `<p>${escapeHtml(text)}</p>`;
      run(
        { action: "add_comment", target: targetId, text },
        {
          type: "create",
          entity: "comment",
          entityId: crypto.randomUUID(),
          fields: { work_item_id: targetId, body_html: bodyHtml },
        }
      );
      continue;
    }

    if (actionType === "assign" || actionType === "add_label") {
      const key = actionType === "assign" ? "assignee_ids" : "label_ids";
      const id = String(
        (actionType === "assign" ? (action.user_id ?? action.assignee_id) : action.label_id) ?? action.value ?? ""
      );
      if (!id) continue;
      const current = idsOf(rowOf(sql, "work_item", targetId)?.[key]);
      // The server checks the person is in the project and the label belongs to it.
      updateItem(targetId, { [key]: [...new Set([...current, id])] }, { action: actionType, target: targetId, id });
      continue;
    }

    if (actionType === "move_to_cycle") {
      const cycleId = String(action.cycle_id ?? action.value ?? "");
      updateItem(
        targetId,
        { cycle_id: cycleId || null },
        { action: "move_to_cycle", target: targetId, cycle_id: cycleId }
      );
      continue;
    }

    if (actionType === "archive" || actionType === "archive_item") {
      const archivedAt = Math.floor(Date.now() / 1000);
      updateItem(targetId, { archived_at: archivedAt }, { action: "archive_item", target: targetId });
      continue;
    }

    if (actionType === "ask_agent") {
      const refused = askAgent(sql, ruleId, actorId, targetId, action);
      taken.push({ action: "ask_agent", target: targetId, ...(refused && { refused }) });
      if (refused) ok = false;
      continue;
    }

    if (actionType === "notify") {
      const receiverId = String(action.user_id ?? action.receiver_id ?? "");
      const item = rowOf(sql, "work_item", targetId);
      if (!receiverId || !item) continue;
      // Only someone who may see the work item hears about it.
      const project = rowOf(sql, "project", projectId);
      if (
        !canSeeWorkItem(
          projectRole(sql, receiverId, projectId),
          project?.guest_view_all_features === 1,
          item.created_by === receiverId
        )
      ) {
        taken.push({ action: "notify", receiver_id: receiverId, refused: "receiver_cannot_see_work_item" });
        ok = false;
        continue;
      }
      const now = Math.floor(Date.now() / 1000);
      run(
        { action: "notify", receiver_id: receiverId },
        {
          type: "create",
          entity: "notification",
          entityId: crypto.randomUUID(),
          fields: {
            project_id: projectId,
            receiver_id: receiverId,
            work_item_id: targetId,
            field: "automation",
            verb: "notified",
            actor_id: AUTOMATION_ACTOR,
            new_value: String(action.message ?? action.title ?? "Automation triggered").slice(0, 500),
            old_value: null,
            comment_id: null,
            is_mention: 0,
            read_at: null,
            archived_at: null,
            created_by: actorId,
            created_at: now,
            updated_at: now,
          },
        }
      );
    }
  }
  return { taken, ok };
};

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Runs matching automation rules for a committed operation.
 * Guarded against infinite loops: depth <= 3, and each rule runs at most once per root change.
 */
export const runAutomations = (
  sql: TSqlLike,
  op: TOperation,
  preparedFields: Record<string, unknown>,
  rowBefore: TRow | undefined,
  nowSeconds: number,
  commitAction: TCommitAction,
  context: TAutomationContext = { depth: 0, executedRules: new Set() }
) => {
  // Loop guard: maximum depth of 3
  if (context.depth >= 3) return;

  const workItemId = workItemIdOf(op, preparedFields);
  if (!workItemId) return;

  const workItem =
    rowOf(sql, "work_item", workItemId) ?? (op.type === "delete" && op.entity === "work_item" ? rowBefore : undefined);
  if (!workItem) return;

  const projectId = String(workItem.project_id);
  const rules = sql
    .exec("SELECT * FROM automation_rules WHERE project_id = ? AND enabled = 1", projectId)
    .toArray() as unknown as TAutomationRuleRow[];

  for (const rule of rules) {
    // Loop guard: rule cannot run more than once per root change
    if (context.executedRules.has(rule.id)) continue;

    const { matches, event } = matchesTrigger(sql, op, preparedFields, rowBefore, rule.trigger);
    if (!matches) continue;

    // Mark as executed for this root change
    context.executedRules.add(rule.id);

    // Re-read current workItem in case a previous rule's action modified it
    const currentWorkItem = rowOf(sql, "work_item", workItemId) ?? workItem;

    const conditionsPass = evaluateConditions(sql, currentWorkItem, rule.conditions, nowSeconds * 1000);
    if (!conditionsPass) {
      logRun(sql, rule, workItemId, event, [], "skipped", nowSeconds);
      continue;
    }

    runRuleOn(sql, rule, currentWorkItem, event, nowSeconds, commitAction, {
      depth: context.depth + 1,
      executedRules: context.executedRules,
    });
  }
};

/** Runs a rule's actions on one work item and logs the run. */
const runRuleOn = (
  sql: TSqlLike,
  rule: TAutomationRuleRow,
  workItem: TRow,
  event: string,
  nowSeconds: number,
  commitAction: TCommitAction,
  nextContext: TAutomationContext
) => {
  let outcome: { taken: unknown; ok: boolean };
  try {
    outcome = executeActions(
      sql,
      rule.id,
      rule.created_by,
      String(workItem.project_id),
      workItem,
      rule.actions,
      commitAction,
      nextContext
    );
  } catch (error) {
    outcome = { taken: { error: String(error) }, ok: false };
  }
  logRun(sql, rule, String(workItem.id), event, outcome.taken, outcome.ok ? "success" : "failed", nowSeconds);
};

const logRun = (
  sql: TSqlLike,
  rule: TAutomationRuleRow,
  workItemId: string | null,
  event: string,
  taken: unknown,
  status: "success" | "failed" | "skipped",
  nowSeconds: number
) =>
  sql.exec(
    `INSERT INTO automation_runs (id, rule_id, project_id, work_item_id, trigger_event, actions_taken, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    rule.id,
    rule.project_id,
    workItemId,
    event,
    JSON.stringify(taken),
    status,
    nowSeconds
  );

// Scheduled loops

const DAY_MS = 86_400_000;
/** Work items one scheduled run may change. */
export const LOOP_ITEM_LIMIT = 50;

/**
 * When a scheduled rule next runs after `afterMs`, or null if the rule is not scheduled.
 * Trigger: { event: "schedule", every: "day" | "week", minute: 0-1439, weekday?: 0-6 } in UTC
 * (the browser converts from the person's time zone, so a daylight-saving change moves it an hour).
 */
export const nextScheduledRun = (triggerJson: string, afterMs: number): number | null => {
  const trigger = parseJson<Record<string, unknown>>(triggerJson, {});
  if (trigger.event !== "schedule") return null;
  const minute = Number(trigger.minute);
  const weekly = trigger.every === "week";
  const weekday = Number(trigger.weekday ?? 1);
  if (!Number.isInteger(minute) || minute < 0 || minute >= 1440) return null;
  if (weekly && !(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) return null;
  const midnight = Math.floor(afterMs / DAY_MS) * DAY_MS;
  let next = midnight + minute * 60_000;
  if (next <= afterMs) next += DAY_MS;
  if (weekly) next += ((weekday - new Date(next).getUTCDay() + 7) % 7) * DAY_MS;
  return next;
};

const scheduledRules = (sql: TSqlLike) =>
  sql
    .exec("SELECT * FROM automation_rules WHERE enabled = 1 AND json_extract(trigger, '$.event') = 'schedule'")
    .toArray() as unknown as TAutomationRuleRow[];

/** When the rule last ran, in ms (its creation if never). */
const lastRunMs = (sql: TSqlLike, rule: TAutomationRuleRow) => {
  const last = one(sql, "SELECT max(created_at) AS t FROM automation_runs WHERE rule_id = ?", rule.id)?.t;
  return Math.max(Number(last ?? 0), Number(rule.created_at)) * 1000;
};

/** The earliest time any scheduled rule is due, or null when there are none. */
export const nextLoopDueMs = (sql: TSqlLike): number | null => {
  let earliest: number | null = null;
  for (const rule of scheduledRules(sql)) {
    const next = nextScheduledRun(rule.trigger, lastRunMs(sql, rule));
    if (next !== null && (earliest === null || next < earliest)) earliest = next;
  }
  return earliest;
};

/**
 * Runs every scheduled rule that is due: its actions on each open work item that meets its
 * conditions. Runs missed while nothing woke the workspace collapse into one.
 */
export const runScheduledAutomations = (sql: TSqlLike, nowMs: number, commitAction: TCommitAction) => {
  const nowSeconds = Math.floor(nowMs / 1000);
  for (const rule of scheduledRules(sql)) {
    const due = nextScheduledRun(rule.trigger, lastRunMs(sql, rule));
    if (due === null || due > nowMs) continue;
    // Without a condition a loop would touch every work item in the project.
    if (parseJson<unknown[]>(rule.conditions, []).length === 0) {
      logRun(sql, rule, null, "schedule", { refused: "condition_required" }, "failed", nowSeconds);
      continue;
    }
    const items = (
      sql
        .exec("SELECT * FROM work_items WHERE project_id = ? AND archived_at IS NULL", rule.project_id)
        .toArray() as TRow[]
    ).filter((item) => evaluateConditions(sql, item, rule.conditions, nowMs));
    if (items.length === 0) {
      logRun(sql, rule, null, "schedule", { matched: 0 }, "skipped", nowSeconds);
      continue;
    }
    // ponytail: a fixed cap per run; the rest wait for the next run. Page through if teams need more.
    for (const item of items.slice(0, LOOP_ITEM_LIMIT)) {
      runRuleOn(sql, rule, item, "schedule", nowSeconds, commitAction, {
        depth: 1,
        executedRules: new Set([rule.id]),
      });
    }
  }
};
