// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import React, { useEffect, useState, useCallback } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Plus, Trash2, CheckCircle2, XCircle, AlertCircle, PlayCircle } from "lucide-react";
import { ToggleSwitch, Button } from "@plane/ui";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { automationService, type TAutomationRule, type TAutomationRun } from "@/services/automation.service";

const formatTrigger = (trigger: Record<string, unknown>) => {
  const event = String(trigger.event ?? trigger.type ?? "");
  if (event === "state_changed") return "When work item state changes";
  if (event === "work_item_created") return "When work item is created";
  if (event === "comment_added") return "When a comment is added";
  return `When ${event}`;
};

const formatConditions = (conditions: Array<Record<string, unknown>>) => {
  if (!conditions.length) return "Always (no condition)";
  return conditions
    .map((c) => {
      const type = String(c.condition ?? c.type ?? c.field ?? "");
      if (type === "all_siblings_done") return "all sub-items are completed";
      if (type === "state_group") return `state is ${String(c.value)}`;
      if (type === "priority") return `priority is ${String(c.value)}`;
      return `${type} equals ${String(c.value)}`;
    })
    .join(" and ");
};

const formatActions = (actions: Array<Record<string, unknown>>) => {
  if (!actions.length) return "No actions";
  return actions
    .map((a) => {
      const type = String(a.action ?? a.type ?? "");
      if (type === "set_parent_state") return "mark parent completed";
      if (type === "add_comment") return `comment "${String(a.comment ?? "")}"`;
      if (type === "set_field") return `set ${String(a.field)} to ${String(a.value)}`;
      return type;
    })
    .join(", ");
};

export const CustomAutomationRules = observer(function CustomAutomationRules() {
  const { workspaceSlug, projectId } = useParams() as { workspaceSlug: string; projectId: string };

  const [rules, setRules] = useState<TAutomationRule[]>([]);
  const [runs, setRuns] = useState<TAutomationRun[]>([]);
  const [loading, setLoading] = useState(true);

  // New rule form states
  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState("state_changed");
  const [conditionType, setConditionType] = useState("all_siblings_done");
  const [actionType, setActionType] = useState("parent_completed_and_comment");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!workspaceSlug || !projectId) return;
    try {
      const [rulesData, runsData] = await Promise.all([
        automationService.listRules(workspaceSlug, projectId),
        automationService.listRuns(workspaceSlug, projectId).catch(() => []),
      ]);
      setRules(rulesData);
      setRuns(runsData);
    } catch {
      // Ignored if not yet initialized
    } finally {
      setLoading(false);
    }
  }, [workspaceSlug, projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggle = async (rule: TAutomationRule) => {
    try {
      const updated = await automationService.updateRule(workspaceSlug, projectId, rule.id, {
        enabled: !rule.enabled,
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to update rule." });
    }
  };

  const handleDelete = async (ruleId: string) => {
    try {
      await automationService.deleteRule(workspaceSlug, projectId, ruleId);
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Deleted", message: "Automation rule removed." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to delete rule." });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Validation error", message: "Rule name is required." });
      return;
    }

    setSubmitting(true);
    try {
      let trigger: Record<string, unknown> = { event: triggerType };
      if (triggerType === "state_changed" && conditionType === "all_siblings_done") {
        trigger = { event: "state_changed", to_state_group: "completed" };
      }

      const conditions: Array<Record<string, unknown>> = [];
      if (conditionType === "all_siblings_done") {
        conditions.push({ condition: "all_siblings_done" });
      } else if (conditionType === "completed_state") {
        conditions.push({ field: "state_group", operator: "equals", value: "completed" });
      } else if (conditionType === "high_priority") {
        conditions.push({ field: "priority", operator: "equals", value: "high" });
      }

      const actions: Array<Record<string, unknown>> = [];
      if (actionType === "parent_completed_and_comment") {
        actions.push({ action: "set_parent_state", state_group: "completed" });
        actions.push({ action: "add_comment", target: "parent", comment: "All sub-items finished" });
      } else if (actionType === "set_parent_completed") {
        actions.push({ action: "set_parent_state", state_group: "completed" });
      } else if (actionType === "set_completed") {
        actions.push({ action: "set_field", field: "state", value: "completed" });
      } else if (actionType === "add_comment") {
        actions.push({ action: "add_comment", comment: "Automated update applied." });
      }

      const newRule = await automationService.createRule(workspaceSlug, projectId, {
        name: name.trim(),
        enabled: true,
        trigger,
        conditions,
        actions,
      });

      setRules((prev) => [...prev, newRule]);
      setName("");
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Created", message: "Automation rule created." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to create rule." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mt-8 space-y-8">
      {/* Rules list */}
      <div className="border-custom-border-200 bg-custom-background-100 rounded-lg border p-5">
        <h3 className="text-base text-custom-text-100 font-semibold">Project Automation Rules</h3>
        <p className="text-sm text-custom-text-300 mt-1">
          Trigger actions automatically when work items change or events occur.
        </p>

        {loading ? (
          <div className="text-sm text-custom-text-400 py-6 text-center">Loading rules...</div>
        ) : rules.length === 0 ? (
          <div className="text-sm text-custom-text-400 py-6 text-center">
            No automation rules configured yet. Create your first rule below.
          </div>
        ) : (
          <div className="divide-custom-border-200 mt-4 divide-y">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-center justify-between gap-4 py-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-custom-text-100 font-medium">{rule.name}</span>
                  </div>
                  <div className="text-xs text-custom-text-300 space-x-2">
                    <span className="bg-custom-background-80 text-custom-text-200 inline-block rounded px-2 py-0.5">
                      {formatTrigger(rule.trigger)}
                    </span>
                    <span>&rarr;</span>
                    <span className="bg-custom-background-80 text-custom-text-200 inline-block rounded px-2 py-0.5">
                      If {formatConditions(rule.conditions)}
                    </span>
                    <span>&rarr;</span>
                    <span className="bg-custom-background-80 text-custom-text-200 inline-block rounded px-2 py-0.5">
                      Then {formatActions(rule.actions)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <ToggleSwitch value={rule.enabled} onChange={() => handleToggle(rule)} size="sm" />
                  <button
                    type="button"
                    onClick={() => handleDelete(rule.id)}
                    className="text-custom-text-400 hover:text-red-500 p-1 transition-colors"
                    title="Delete Rule"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Rule Form */}
      <form
        onSubmit={handleCreate}
        className="border-custom-border-200 bg-custom-background-100 space-y-4 rounded-lg border p-5"
      >
        <h4 className="text-sm text-custom-text-100 font-semibold">Add Automation Rule</h4>

        <div>
          <label htmlFor="rule-name" className="text-xs text-custom-text-200 mb-1 block font-medium">
            Rule Name
          </label>
          <input
            id="rule-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Move parent to Done when all sub-items finished"
            className="text-sm border-custom-border-200 bg-custom-background-90 text-custom-text-100 focus:border-custom-primary-100 w-full rounded border px-3 py-2 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="rule-trigger" className="text-xs text-custom-text-200 mb-1 block font-medium">
              1. When (Trigger)
            </label>
            <select
              id="rule-trigger"
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value)}
              className="text-sm border-custom-border-200 bg-custom-background-90 text-custom-text-100 focus:border-custom-primary-100 w-full rounded border px-3 py-2 focus:outline-none"
            >
              <option value="state_changed">Work item state changes</option>
              <option value="work_item_created">Work item is created</option>
              <option value="comment_added">Comment is added</option>
            </select>
          </div>

          <div>
            <label htmlFor="rule-condition" className="text-xs text-custom-text-200 mb-1 block font-medium">
              2. If (Condition)
            </label>
            <select
              id="rule-condition"
              value={conditionType}
              onChange={(e) => setConditionType(e.target.value)}
              className="text-sm border-custom-border-200 bg-custom-background-90 text-custom-text-100 focus:border-custom-primary-100 w-full rounded border px-3 py-2 focus:outline-none"
            >
              <option value="all_siblings_done">Every sibling under parent is completed</option>
              <option value="completed_state">Work item is in completed state</option>
              <option value="high_priority">Work item priority is high</option>
              <option value="none">No conditions (always run)</option>
            </select>
          </div>

          <div>
            <label htmlFor="rule-action" className="text-xs text-custom-text-200 mb-1 block font-medium">
              3. Then (Action)
            </label>
            <select
              id="rule-action"
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className="text-sm border-custom-border-200 bg-custom-background-90 text-custom-text-100 focus:border-custom-primary-100 w-full rounded border px-3 py-2 focus:outline-none"
            >
              <option value="parent_completed_and_comment">
                Mark parent completed & comment &quot;All sub-items finished&quot;
              </option>
              <option value="set_parent_completed">Mark parent completed</option>
              <option value="set_completed">Mark work item completed</option>
              <option value="add_comment">Add comment to work item</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit" variant="primary" size="sm" disabled={submitting || !name.trim()}>
            <Plus className="mr-1 inline h-4 w-4" />
            Add Rule
          </Button>
        </div>
      </form>

      {/* Recent Runs Log */}
      {runs.length > 0 && (
        <div className="border-custom-border-200 bg-custom-background-100 rounded-lg border p-5">
          <h4 className="text-sm text-custom-text-100 mb-3 flex items-center gap-2 font-semibold">
            <PlayCircle className="text-custom-text-300 h-4 w-4" />
            Recent Automation Runs
          </h4>
          <div className="overflow-x-auto">
            <table className="text-xs text-custom-text-200 w-full text-left">
              <thead>
                <tr className="border-custom-border-200 text-custom-text-400 border-b">
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Event</th>
                  <th className="px-3 py-2">Actions Taken</th>
                  <th className="px-3 py-2">Date</th>
                </tr>
              </thead>
              <tbody className="divide-custom-border-200 divide-y">
                {runs.slice(0, 10).map((run) => (
                  <tr key={run.id} className="hover:bg-custom-background-90">
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-1.5 font-medium">
                        {run.status === "success" && <CheckCircle2 className="text-green-500 h-3.5 w-3.5" />}
                        {run.status === "failed" && <XCircle className="text-red-500 h-3.5 w-3.5" />}
                        {run.status === "skipped" && <AlertCircle className="text-custom-text-400 h-3.5 w-3.5" />}
                        <span className="capitalize">{run.status}</span>
                      </span>
                    </td>
                    <td className="font-mono px-3 py-2">{run.trigger_event}</td>
                    <td className="font-mono text-custom-text-300 max-w-xs truncate px-3 py-2 text-[11px]">
                      {run.actions_taken}
                    </td>
                    <td className="text-custom-text-400 px-3 py-2">
                      {new Date(run.created_at * 1000).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
});
