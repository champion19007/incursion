// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Automation rule engine:
// Evaluates active project automation rules when an operation is committed.
// Matches triggers, checks conditions, runs actions and logs each run. Every action is an
// ordinary operation made with the rule creator's permissions (engine.ts commits it through
// prepare()), so a rule can never do more than the admin who wrote it.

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
      op.type === "update" &&
      preparedFields.cycle_id !== undefined &&
      preparedFields.cycle_id !== null &&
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
const evaluateConditions = (sql: TSqlLike, _projectId: string, workItem: TRow, conditionsJson: string): boolean => {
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
      if (!siblings.every((s) => s.state_group === "completed")) return false;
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

/** Runs a rule's actions as `actorId`. Returns what each action did, and whether all were accepted. */
const executeActions = (
  sql: TSqlLike,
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
            actor_id: actorId,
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

    const conditionsPass = evaluateConditions(sql, projectId, currentWorkItem, rule.conditions);
    if (!conditionsPass) {
      sql.exec(
        `INSERT INTO automation_runs (id, rule_id, project_id, work_item_id, trigger_event, actions_taken, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'skipped', ?)`,
        crypto.randomUUID(),
        rule.id,
        projectId,
        workItemId,
        event,
        "[]",
        nowSeconds
      );
      continue;
    }

    const nextContext: TAutomationContext = { depth: context.depth + 1, executedRules: context.executedRules };
    let outcome: { taken: unknown; ok: boolean };
    try {
      outcome = executeActions(
        sql,
        rule.created_by,
        projectId,
        currentWorkItem,
        rule.actions,
        commitAction,
        nextContext
      );
    } catch (error) {
      outcome = { taken: { error: String(error) }, ok: false };
    }
    sql.exec(
      `INSERT INTO automation_runs (id, rule_id, project_id, work_item_id, trigger_event, actions_taken, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      rule.id,
      projectId,
      workItemId,
      event,
      JSON.stringify(outcome.taken),
      outcome.ok ? "success" : "failed",
      nowSeconds
    );
  }
};
