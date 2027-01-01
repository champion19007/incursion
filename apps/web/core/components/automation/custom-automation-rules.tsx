// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import {
  Archive,
  BarChart3,
  Bug,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  GitMerge,
  Inbox,
  ListChecks,
  MessageCircle,
  MinusCircle,
  Plus,
  Repeat,
  ShieldAlert,
  Trash2,
  XCircle,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Loader, ToggleSwitch } from "@incursion/ui";
import { calculateTimeAgo, cn } from "@incursion/utils";
import { SETTINGS_CARD, SettingsSection } from "@/components/settings/section";
import { useUser, useUserPermissions } from "@/hooks/store/user";
import { automationService, type TAutomationRule, type TAutomationRun } from "@/services/automation.service";
import { AutomationBuilder } from "./automation-builder";
import { LOOP_CATEGORIES, LOOP_TEMPLATES, type TLoopDraft, type TLoopTemplate } from "./loop-templates";
import { agentRefusal, asksAgent, describeRule, describeTrigger, eventOf } from "./rule-text";

const CATEGORY_ICON: Record<TLoopTemplate["category"], { icon: LucideIcon; tile: string }> = {
  Bugs: { icon: Bug, tile: "bg-danger-subtle text-danger-primary" },
  Chores: { icon: ListChecks, tile: "bg-success-subtle text-success-primary" },
  Engineering: { icon: GitMerge, tile: "bg-accent-subtle text-accent-primary" },
  Triage: { icon: Inbox, tile: "bg-warning-subtle text-warning-primary" },
  Reporting: { icon: BarChart3, tile: "bg-accent-subtle text-accent-primary" },
  Security: { icon: ShieldAlert, tile: "bg-danger-subtle text-danger-primary" },
  Support: { icon: MessageCircle, tile: "bg-accent-subtle text-accent-primary" },
};

const EVENT_ICON: Record<string, LucideIcon> = {
  schedule: Clock,
  work_item_created: Plus,
  state_changed: CircleDot,
  comment_added: MessageCircle,
  work_item_archived: Archive,
  cycle_assigned: Repeat,
};

const RUN_ICON: Record<TAutomationRun["status"], { icon: LucideIcon; color: string; text: string }> = {
  success: { icon: CheckCircle2, color: "text-success-primary", text: "Done" },
  failed: { icon: XCircle, color: "text-danger-primary", text: "Failed" },
  skipped: { icon: MinusCircle, color: "text-tertiary", text: "Skipped" },
};

const timeAgo = (run: TAutomationRun) => calculateTimeAgo(new Date(run.created_at * 1000));

type TCategoryFilter = "All" | TLoopTemplate["category"];

type Props = {
  /** Rules that come with every project (auto-archive, auto-close), shown under your own. */
  builtIn?: React.ReactNode;
  /** The project; defaults to the one in the address. */
  projectId?: string;
};

/** A project's automations: its rules, the rule builder, ready-made recipes and recent runs. */
export const CustomAutomationRules = observer(function CustomAutomationRules(props: Props) {
  const params = useParams() as { workspaceSlug: string; projectId?: string };
  const workspaceSlug = params.workspaceSlug;
  const projectId = props.projectId ?? params.projectId ?? "";
  const { data: currentUser } = useUser();
  const { allowPermissions } = useUserPermissions();
  const me = currentUser?.id ?? "";
  const canEdit = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);

  const { data, error, mutate } = useSWR(["automation-rules", workspaceSlug, projectId], () =>
    automationService.listRules(workspaceSlug, projectId)
  );
  const { data: runs = [] } = useSWR(["automation-runs", workspaceSlug, projectId], () =>
    automationService.listRuns(workspaceSlug, projectId)
  );
  const rules = data ?? [];
  const setRules = (next: TAutomationRule[]) => mutate(next, { revalidate: false });

  const [building, setBuilding] = useState(false);
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState<TCategoryFilter>("All");

  const create = async (draft: TLoopDraft) => {
    setAdding(true);
    try {
      const created = await automationService.createRule(workspaceSlug, projectId, { ...draft, enabled: true });
      await setRules([...rules, created]);
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Automation added", message: `“${draft.name}” is on.` });
      return true;
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Automation not added", message: "Please try again." });
      return false;
    } finally {
      setAdding(false);
    }
  };

  const toggle = async (rule: TAutomationRule) => {
    const enabled = !rule.enabled;
    const withRule = (list: TAutomationRule[] = [], next: TAutomationRule) =>
      list.map((r) => (r.id === rule.id ? next : r));
    try {
      // The switch moves at once, and goes back if the change is not saved.
      await mutate(
        async (list) =>
          withRule(list, await automationService.updateRule(workspaceSlug, projectId, rule.id, { enabled })),
        { optimisticData: (list) => withRule(list, { ...rule, enabled }), revalidate: false }
      );
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not changed", message: "Please try again." });
    }
  };

  const remove = async (rule: TAutomationRule) => {
    try {
      await automationService.deleteRule(workspaceSlug, projectId, rule.id);
      await setRules(rules.filter((r) => r.id !== rule.id));
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Automation deleted",
        message: `“${rule.name}” will not run again.`,
      });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not deleted", message: "Please try again." });
    }
  };

  const templates = LOOP_TEMPLATES.filter((t) => category === "All" || t.category === category);

  return (
    <>
      {building && <AutomationBuilder me={me} onCreate={create} onClose={() => setBuilding(false)} />}

      <section aria-label="Your automations" className="mt-8">
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-16 font-semibold text-primary">
              Your automations
              {rules.length > 0 && <span className="font-normal ml-1.5 text-tertiary">{rules.length}</span>}
            </h2>
            <p className="mt-0.5 text-13 text-tertiary">Each one runs as the person who made it.</p>
          </div>
          {canEdit && !building && (
            <Button variant="primary" size="lg" prependIcon={<Plus />} onClick={() => setBuilding(true)}>
              New automation
            </Button>
          )}
        </div>
        {error ? (
          <div role="alert" className={cn(SETTINGS_CARD, "flex items-center justify-between gap-4 px-4 py-3.5")}>
            <p className="text-13 text-secondary">Could not load the automations.</p>
            <Button variant="secondary" size="lg" onClick={() => void mutate()}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          <Loader>
            <Loader.Item height="68px" />
          </Loader>
        ) : rules.length === 0 ? (
          <div className={cn(SETTINGS_CARD, "flex flex-col items-center px-4 py-10 text-center")}>
            <span className="grid size-11 place-items-center rounded-xl bg-accent-subtle text-accent-primary">
              <Zap className="size-5" aria-hidden />
            </span>
            <p className="mt-3 text-14 font-semibold text-primary">Nothing runs by itself yet</p>
            <p className="mt-1 max-w-sm text-13 text-tertiary">
              {canEdit
                ? "Add a recipe below with one click, or build your own from scratch."
                : "A project admin can add automations here."}
            </p>
          </div>
        ) : (
          <ul className={SETTINGS_CARD}>
            {rules.map((rule) => {
              const Icon = EVENT_ICON[eventOf(rule.trigger)] ?? Zap;
              const lastRun = runs.find((run) => run.rule_id === rule.id);
              return (
                <li key={rule.id} className="group flex items-center gap-3.5 px-4 py-3.5">
                  <span
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-lg",
                      rule.enabled ? "bg-accent-subtle text-accent-primary" : "bg-layer-1 text-tertiary"
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div className={cn("min-w-0 flex-1", !rule.enabled && "opacity-60")}>
                    <div className="truncate text-13 font-semibold text-primary">{rule.name}</div>
                    <p className="mt-0.5 text-12 text-secondary">{describeRule(rule, me)}</p>
                    <p className="mt-0.5 text-11 text-tertiary">
                      {rule.enabled ? (lastRun ? `Last ran ${timeAgo(lastRun)}` : "Has not run yet") : "Off"}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void remove(rule)}
                        className="grid size-8 place-items-center rounded-md text-tertiary transition-colors hover:bg-layer-1 hover:text-danger-primary focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                        aria-label={`Delete ${rule.name}`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                      <ToggleSwitch
                        // It spends the AI credit of the person who made it, so only they can turn it on.
                        disabled={!rule.enabled && rule.created_by !== me && asksAgent(rule)}
                        value={rule.enabled}
                        onChange={() => void toggle(rule)}
                        label={rule.name}
                        size="sm"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {props.builtIn}

      {canEdit && (
        <SettingsSection title="Recipes" description="Ready-made automations. Add one with a click." card={false}>
          <fieldset aria-label="Recipe type" className="mb-4 flex flex-wrap gap-1.5">
            {(["All", ...LOOP_CATEGORIES] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                aria-pressed={category === filter}
                onClick={() => setCategory(filter)}
                className={cn(
                  "h-7 rounded-full border px-3 text-12 font-medium transition-colors max-md:h-9",
                  category === filter
                    ? "border-accent-strong bg-accent-subtle text-accent-primary"
                    : "border-subtle text-secondary hover:bg-layer-1-hover"
                )}
              >
                {filter}
              </button>
            ))}
          </fieldset>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => {
              const draft = template.build(me);
              const added = rules.some((r) => r.name === draft.name);
              const { icon: Icon, tile } = CATEGORY_ICON[template.category];
              return (
                <li key={template.id} className="flex flex-col rounded-xl border border-subtle bg-layer-2 p-4">
                  <span className={cn("grid size-9 place-items-center rounded-lg", tile)}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <h3 className="mt-3 text-13 font-semibold text-primary">{template.title}</h3>
                  <p className="mt-1 grow text-12 text-secondary">{template.description}</p>
                  <div className="mt-4 flex min-h-7 items-center justify-between gap-2">
                    <span className="text-11 text-tertiary">{describeTrigger(draft.trigger)}</span>
                    {added ? (
                      <span className="flex shrink-0 items-center gap-1 text-12 font-medium text-success-primary">
                        <Check className="size-3.5" aria-hidden />
                        Added
                      </span>
                    ) : (
                      <Button
                        variant="secondary"
                        size="base"
                        disabled={adding || !data}
                        onClick={() => void create(draft)}
                        aria-label={`Add ${template.title}`}
                      >
                        Add
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </SettingsSection>
      )}

      {runs.length > 0 && (
        <SettingsSection title="Recent runs" description="What your automations did lately.">
          {runs.slice(0, 15).map((run) => {
            const { icon: Icon, color, text } = RUN_ICON[run.status];
            const why = agentRefusal(run.actions_taken);
            return (
              <div key={run.id} className="flex items-center gap-3 px-4 py-2.5 text-12" title={run.actions_taken}>
                <Icon className={cn("size-4 shrink-0", color)} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium text-primary">
                  {rules.find((r) => r.id === run.rule_id)?.name ?? "Deleted automation"}
                </span>
                <span className="text-secondary">
                  {text}
                  {why && `: ${why}`}
                </span>
                <span className="w-28 shrink-0 text-right text-tertiary">{timeAgo(run)}</span>
              </div>
            );
          })}
        </SettingsSection>
      )}
    </>
  );
});
