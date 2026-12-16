// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import React, { useEffect, useState, useCallback } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  BarChart3,
  Bug,
  CheckCircle2,
  GitMerge,
  Inbox,
  ListChecks,
  MessageCircle,
  PlayCircle,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { ToggleSwitch, Button } from "@plane/ui";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { useUser, useUserPermissions } from "@/hooks/store/user";
import { automationService, type TAutomationRule, type TAutomationRun } from "@/services/automation.service";
import {
  LOOP_CATEGORIES,
  LOOP_TEMPLATES,
  WEEKDAYS,
  describeSchedule,
  toUtcSchedule,
  type TEvery,
  type TLoopDraft,
  type TLoopTemplate,
} from "./loop-templates";

const CATEGORY_ICON: Record<TLoopTemplate["category"], { icon: LucideIcon; color: string }> = {
  Bugs: { icon: Bug, color: "text-danger-primary" },
  Chores: { icon: ListChecks, color: "text-success-primary" },
  Engineering: { icon: GitMerge, color: "text-accent-primary" },
  Triage: { icon: Inbox, color: "text-warning-primary" },
  Reporting: { icon: BarChart3, color: "text-accent-primary" },
  Security: { icon: ShieldAlert, color: "text-danger-primary" },
  Support: { icon: MessageCircle, color: "text-accent-primary" },
};

type TCategoryFilter = "All" | TLoopTemplate["category"];
const CATEGORY_FILTERS: TCategoryFilter[] = ["All", ...LOOP_CATEGORIES];

/** One part of a recipe's sentence: When ..., If ..., Then .... */
const Step = ({ word, children }: { word: string; children: React.ReactNode }) => (
  <span className="rounded-md border border-subtle px-2 py-0.5 text-secondary">
    <span className="font-medium text-accent-primary">{word}</span> {children}
  </span>
);

type TJson = Record<string, unknown>;

const TRIGGERS: Record<string, string> = {
  schedule: "On a schedule",
  work_item_created: "Work item is created",
  state_changed: "State changes",
  comment_added: "Comment is added",
  work_item_archived: "Work item is archived",
  cycle_assigned: "Work item is added to a cycle",
};

const formatTrigger = (trigger: TJson) => {
  const event = String(trigger.event ?? trigger.type ?? "");
  if (event === "schedule") return describeSchedule(trigger);
  if (event === "state_changed" && trigger.to_state_group) return `When moved to ${String(trigger.to_state_group)}`;
  return `When ${(TRIGGERS[event] ?? event).toLowerCase()}`;
};

/** The trigger after a recipe's "When": "every day at 09:00", "work item is created". */
const triggerChip = (trigger: TJson) => {
  const text = formatTrigger(trigger).replace(/^When /, "");
  return text.charAt(0).toLowerCase() + text.slice(1);
};

const formatCondition = (c: TJson) => {
  const type = String(c.type ?? c.condition ?? c.field ?? "");
  if (type === "all_siblings_done") return "all sub-items are completed";
  if (type === "has_sub_items") return "it has sub-items";
  if (type === "open") return "it is still open";
  if (type === "overdue") return "it is past its target date";
  if (type === "due_within_days") return `it is due within ${String(c.value)} days`;
  if (type === "unassigned") return "nobody is assigned";
  if (type === "label_name") return `it has a “${String(c.value)}” label`;
  if (type === "not_updated_for_days") return `no update for ${String(c.value)} days`;
  if (type === "state_group") return `state is ${String(c.value)}`;
  if (type === "priority") return `priority is ${String(c.value)}`;
  return `${type} is ${String(c.value)}`;
};

const formatAction = (a: TJson, me?: string) => {
  const type = String(a.action ?? a.type ?? "");
  const who = a.user_id === me ? "me" : "a member";
  if (type === "set_parent_state") return "complete the parent";
  if (type === "add_comment") return `comment “${String(a.comment ?? "")}”`;
  if (type === "set_priority") return `set priority to ${String(a.value)}`;
  if (type === "set_state") return `move to ${String(a.value ?? a.state_id)}`;
  if (type === "set_field") return `set ${String(a.field)} to ${String(a.value)}`;
  if (type === "assign") return `assign to ${who}`;
  if (type === "notify") return `notify ${who}`;
  if (type === "archive" || type === "archive_item") return "archive work item";
  return type;
};

// The builder offers one condition and one action; templates may combine several.
const CONDITIONS: Record<string, string> = {
  none: "Always",
  open: "Work item is open",
  bug: "Has a “bug” label",
  overdue: "Past its target date",
  due_soon: "Due within 3 days",
  unassigned: "Nobody is assigned",
  stale: "No update for some days",
  started: "State is started",
  completed: "State is completed",
  urgent: "Priority is urgent",
  high: "Priority is high",
  siblings: "All sub-items are completed",
};

const ACTIONS: Record<string, string> = {
  comment: "Add a comment",
  urgent: "Set priority to urgent",
  high: "Set priority to high",
  started: "Move to started",
  completed: "Move to completed",
  archive: "Archive work item",
  assign_me: "Assign to me",
  notify_me: "Notify me",
  parent: "Complete the parent",
};

const conditionFor = (key: string, staleDays: number): TJson[] =>
  ({
    none: [],
    open: [{ type: "open" }],
    bug: [{ type: "label_name", value: "bug" }],
    overdue: [{ type: "overdue" }],
    due_soon: [{ type: "due_within_days", value: 3 }],
    unassigned: [{ type: "unassigned" }],
    stale: [{ type: "not_updated_for_days", value: staleDays }],
    started: [{ type: "state_group", value: "started" }],
    completed: [{ type: "state_group", value: "completed" }],
    urgent: [{ type: "priority", value: "urgent" }],
    high: [{ type: "priority", value: "high" }],
    siblings: [{ type: "all_siblings_done" }],
  })[key] ?? [];

const actionFor = (key: string, comment: string, me: string): TJson[] =>
  ({
    comment: [{ action: "add_comment", comment }],
    urgent: [{ action: "set_priority", value: "urgent" }],
    high: [{ action: "set_priority", value: "high" }],
    started: [{ action: "set_state", value: "started" }],
    completed: [{ action: "set_state", value: "completed" }],
    archive: [{ action: "archive_item" }],
    assign_me: [{ action: "assign", user_id: me }],
    notify_me: [{ action: "notify", user_id: me, message: "An automation needs your attention" }],
    parent: [{ action: "set_parent_state", state_group: "completed" }],
  })[key] ?? [];

const minuteOf = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

const FIELD =
  "w-full rounded-md border border-subtle bg-surface-1 px-3 py-2 text-13 text-primary focus:border-accent-strong focus:outline-none";
const LABEL = "mb-1 block text-12 font-medium text-secondary";

type Props = {
  /** Rules that come with every project (auto-archive, auto-close), shown under your own. */
  builtIn?: React.ReactNode;
  /** The project; defaults to the one in the address. */
  projectId?: string;
};

/** A project's automations: the recipes, the rule builder, its rules and recent runs. */
export const CustomAutomationRules = observer(function CustomAutomationRules(props: Props) {
  const params = useParams() as { workspaceSlug: string; projectId?: string };
  const workspaceSlug = params.workspaceSlug;
  const projectId = props.projectId ?? params.projectId ?? "";
  const { data: currentUser } = useUser();
  const { allowPermissions } = useUserPermissions();
  const me = currentUser?.id ?? "";
  const canEdit = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);

  const [rules, setRules] = useState<TAutomationRule[]>([]);
  const [runs, setRuns] = useState<TAutomationRun[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState("schedule");
  const [every, setEvery] = useState<TEvery>("day");
  const [weekday, setWeekday] = useState(1);
  const [time, setTime] = useState("09:00");
  const [conditionType, setConditionType] = useState("overdue");
  const [staleDays, setStaleDays] = useState(14);
  const [actionType, setActionType] = useState("comment");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [category, setCategory] = useState<TCategoryFilter>("All");
  const [query, setQuery] = useState("");
  const [showBuilder, setShowBuilder] = useState(false);

  const loadData = useCallback(async () => {
    if (!workspaceSlug || !projectId) return;
    setLoading(true);
    try {
      const [rulesData, runsData] = await Promise.all([
        automationService.listRules(workspaceSlug, projectId),
        automationService.listRuns(workspaceSlug, projectId).catch(() => []),
      ]);
      setRules(rulesData);
      setRuns(runsData);
    } catch {
      setRules([]);
      setRuns([]);
    } finally {
      setLoading(false);
    }
  }, [workspaceSlug, projectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const create = async (draft: TLoopDraft) => {
    setSubmitting(true);
    try {
      const created = await automationService.createRule(workspaceSlug, projectId, { ...draft, enabled: true });
      setRules((prev) => [...prev, created]);
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Automation added", message: `“${draft.name}” is on.` });
      return true;
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Automation not added", message: "Please try again." });
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (rule: TAutomationRule) => {
    try {
      const updated = await automationService.updateRule(workspaceSlug, projectId, rule.id, {
        enabled: !rule.enabled,
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to update the automation." });
    }
  };

  const handleDelete = async (ruleId: string) => {
    try {
      await automationService.deleteRule(workspaceSlug, projectId, ruleId);
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Deleted", message: "Automation removed." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to delete the automation." });
    }
  };

  // A scheduled automation with no condition would touch every work item; the server refuses it too.
  const needsCondition = triggerType === "schedule" && conditionType === "none";
  const needsComment = actionType === "comment" && !comment.trim();

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || needsCondition || needsComment) return;
    const trigger = triggerType === "schedule" ? toUtcSchedule(every, minuteOf(time), weekday) : { event: triggerType };
    const ok = await create({
      name: name.trim(),
      trigger,
      conditions: conditionFor(conditionType, staleDays),
      actions: actionFor(actionType, comment.trim(), me),
    });
    if (ok) {
      setName("");
      setComment("");
    }
  };

  const needle = query.trim().toLowerCase();
  const visibleTemplates = LOOP_TEMPLATES.filter(
    (t) =>
      (category === "All" || t.category === category) &&
      (!needle || `${t.title} ${t.description} ${t.category}`.toLowerCase().includes(needle))
  );
  const countOf = (filter: TCategoryFilter) =>
    filter === "All" ? LOOP_TEMPLATES.length : LOOP_TEMPLATES.filter((t) => t.category === filter).length;

  const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? "Deleted automation";

  return (
    <div className="mt-6 space-y-8">
      <section className="rounded-lg border border-subtle p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-14 font-semibold text-primary">
              Your automations{rules.length > 0 && <span className="ml-1.5 text-tertiary">{rules.length}</span>}
            </h3>
            <p className="mt-1 text-13 text-tertiary">
              Each automation runs as the person who made it, so it can do nothing they could not.
            </p>
          </div>
          {canEdit && (
            <Button variant="neutral-primary" size="sm" onClick={() => setShowBuilder((open) => !open)}>
              {showBuilder ? "Close the builder" : "Build your own"}
            </Button>
          )}
        </div>
        {loading ? (
          <div className="py-6 text-center text-13 text-tertiary">Loading automations…</div>
        ) : rules.length === 0 ? (
          <div className="py-6 text-center text-13 text-tertiary">
            No automations yet. {canEdit ? "Add a recipe below, or build your own." : ""}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-subtle">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-center justify-between gap-4 py-4">
                <div className="min-w-0 space-y-1">
                  <div className="text-14 font-medium text-primary">{rule.name}</div>
                  <div className="flex flex-wrap items-center gap-1.5 text-12 text-secondary">
                    <span className="rounded bg-layer-1 px-2 py-0.5">{formatTrigger(rule.trigger)}</span>
                    <span aria-hidden>→</span>
                    <span className="rounded bg-layer-1 px-2 py-0.5">
                      {rule.conditions.length ? `If ${rule.conditions.map(formatCondition).join(" and ")}` : "Always"}
                    </span>
                    <span aria-hidden>→</span>
                    <span className="rounded bg-layer-1 px-2 py-0.5">
                      {rule.actions.map((a) => formatAction(a, me)).join(", ") || "No actions"}
                    </span>
                  </div>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 items-center gap-3">
                    <ToggleSwitch
                      value={rule.enabled}
                      onChange={() => void handleToggle(rule)}
                      label={rule.name}
                      size="sm"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDelete(rule.id)}
                      className="p-1 text-tertiary transition-colors hover:text-danger-primary"
                      aria-label={`Delete ${rule.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {canEdit && showBuilder && (
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4 rounded-lg border border-subtle p-5">
          <h3 className="text-14 font-semibold text-primary">Build your own</h3>
          <div>
            <label htmlFor="rule-name" className={LABEL}>
              Name
            </label>
            <input
              id="rule-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Friday check of overdue work"
              className={FIELD}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <label htmlFor="rule-trigger" className={LABEL}>
                1. When
              </label>
              <select
                id="rule-trigger"
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value)}
                className={FIELD}
              >
                {Object.entries(TRIGGERS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {triggerType === "schedule" && (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="How often"
                    value={every}
                    onChange={(e) => setEvery(e.target.value as TEvery)}
                    className={FIELD}
                  >
                    <option value="day">Every day</option>
                    <option value="week">Every week</option>
                  </select>
                  <input
                    aria-label="Time"
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className={FIELD}
                  />
                  {every === "week" && (
                    <select
                      aria-label="Day of the week"
                      value={weekday}
                      onChange={(e) => setWeekday(Number(e.target.value))}
                      className={`${FIELD} col-span-2`}
                    >
                      {WEEKDAYS.map((day, index) => (
                        <option key={day} value={index}>
                          {day}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="rule-condition" className={LABEL}>
                2. If
              </label>
              <select
                id="rule-condition"
                value={conditionType}
                onChange={(e) => setConditionType(e.target.value)}
                className={FIELD}
              >
                {Object.entries(CONDITIONS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {conditionType === "stale" && (
                <input
                  aria-label="Days without an update"
                  type="number"
                  min={1}
                  max={365}
                  value={staleDays}
                  onChange={(e) => setStaleDays(Math.max(1, Number(e.target.value) || 1))}
                  className={FIELD}
                />
              )}
              {needsCondition && (
                <p className="text-12 text-danger-primary">
                  A scheduled automation needs a condition, or it would change every work item.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="rule-action" className={LABEL}>
                3. Then
              </label>
              <select
                id="rule-action"
                value={actionType}
                onChange={(e) => setActionType(e.target.value)}
                className={FIELD}
              >
                {Object.entries(ACTIONS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {actionType === "comment" && (
                <input
                  aria-label="Comment"
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="What the comment says"
                  className={FIELD}
                />
              )}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={submitting || !name.trim() || needsCondition || needsComment}
            >
              <Plus className="mr-1 inline size-4" />
              Add automation
            </Button>
          </div>
        </form>
      )}

      {props.builtIn}

      {canEdit && (
        <section aria-labelledby="recipes-title" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="recipes-title" className="text-16 font-semibold text-primary">
                Add from a recipe
              </h2>
              <p className="mt-1 text-13 text-secondary">
                Ready-made automations for bugs, reminders and chores. Add one, then switch it on or off any time.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
            <div className="space-y-2">
              <label className="flex items-center gap-2 rounded-md border border-subtle px-2.5 py-1.5 focus-within:border-accent-strong">
                <Search className="size-3.5 shrink-0 text-tertiary" aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find a recipe"
                  aria-label="Find a recipe"
                  className="w-full bg-transparent text-13 text-primary outline-none placeholder:text-placeholder"
                />
              </label>
              <nav aria-label="Recipe categories" className="flex gap-1 overflow-x-auto md:flex-col">
                {CATEGORY_FILTERS.map((filter) => {
                  const Icon = filter === "All" ? ListChecks : CATEGORY_ICON[filter].icon;
                  return (
                    <button
                      key={filter}
                      type="button"
                      aria-pressed={category === filter}
                      onClick={() => setCategory(filter)}
                      className={`flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-colors ${
                        category === filter
                          ? "bg-layer-1 font-medium text-primary"
                          : "text-secondary hover:bg-layer-transparent-hover"
                      }`}
                    >
                      <Icon className="size-3.5 shrink-0" aria-hidden />
                      <span className="flex-1">{filter}</span>
                      <span className="text-11 text-tertiary">{countOf(filter)}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <ul className="divide-y divide-subtle rounded-lg border border-subtle">
              {visibleTemplates.length === 0 && (
                <li className="p-4 text-13 text-tertiary">No recipe matches. Build your own instead.</li>
              )}
              {visibleTemplates.map((template) => {
                const draft = template.build(me);
                const added = rules.find((r) => r.name === draft.name);
                const { icon: Icon, color } = CATEGORY_ICON[template.category];
                return (
                  <li key={template.id} className="flex items-start gap-3 p-4">
                    <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="text-14 font-medium text-primary">{template.title}</div>
                      <p className="text-13 text-secondary">{template.description}</p>
                      <div className="flex flex-wrap gap-1.5 text-12">
                        <Step word="When">{triggerChip(draft.trigger)}</Step>
                        <Step word="If">
                          {draft.conditions.length ? draft.conditions.map(formatCondition).join(" and ") : "always"}
                        </Step>
                        <Step word="Then">
                          {draft.actions
                            .map((a) => (a.action === "add_comment" ? "add a comment" : formatAction(a, me)))
                            .join(", ")}
                        </Step>
                      </div>
                    </div>
                    {added ? (
                      // Added: switch it on or off here; delete it in the list below.
                      <label className="flex shrink-0 items-center gap-2 text-12 text-secondary">
                        {added.enabled ? "On" : "Off"}
                        <ToggleSwitch
                          value={added.enabled}
                          onChange={() => void handleToggle(added)}
                          label={template.title}
                          size="sm"
                        />
                      </label>
                    ) : (
                      <Button
                        variant="neutral-primary"
                        size="sm"
                        disabled={submitting}
                        onClick={() => void create(draft)}
                        className="shrink-0"
                        aria-label={`Add ${template.title}`}
                      >
                        <Plus className="mr-1 inline size-3.5" />
                        Add
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {runs.length > 0 && (
        <section className="rounded-lg border border-subtle p-5">
          <h3 className="mb-3 flex items-center gap-2 text-14 font-semibold text-primary">
            <PlayCircle className="size-4 text-tertiary" />
            Recent runs
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-12 text-secondary">
              <thead>
                <tr className="border-b border-subtle text-tertiary">
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Automation</th>
                  <th className="px-3 py-2 font-medium">Started by</th>
                  <th className="px-3 py-2 font-medium">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {runs.slice(0, 15).map((run) => (
                  <tr key={run.id}>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-1.5 font-medium capitalize">
                        {run.status === "success" && <CheckCircle2 className="size-3.5 text-success-primary" />}
                        {run.status === "failed" && <XCircle className="size-3.5 text-danger-primary" />}
                        {run.status === "skipped" && <AlertCircle className="size-3.5 text-tertiary" />}
                        {run.status}
                      </span>
                    </td>
                    <td className="px-3 py-2" title={run.actions_taken}>
                      {ruleName(run.rule_id)}
                    </td>
                    <td className="px-3 py-2">
                      {run.trigger_event === "schedule" ? "Schedule" : run.trigger_event.replaceAll("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-tertiary">{new Date(run.created_at * 1000).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
});
