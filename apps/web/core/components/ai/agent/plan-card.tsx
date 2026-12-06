// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
// oxlint-disable oxc/no-map-spread -- React state is copied, never changed in place

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Calendar, Check, Lock, Plus, ShieldAlert, Users } from "lucide-react";
import { Button } from "@plane/propel/button";
import { cn } from "@plane/utils";
import type { TAiAgentExecutionResult, TAiAgentPlan, TAiPriority } from "@/edge/session";
import { starterCycle } from "./plans";

const PRIORITIES: TAiPriority[] = ["urgent", "high", "medium", "low", "none"];
const PRIORITY_TONE: Partial<Record<TAiPriority, string>> = {
  urgent: "text-danger-primary",
  high: "text-warning-primary",
  medium: "text-accent-primary",
};

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The plan without the items and risks the person unticked, and without links to removed items. */
const keptPlan = (plan: TAiAgentPlan, droppedItems: Set<string>, droppedRisks: Set<number>): TAiAgentPlan => {
  const items = plan.items.filter((item) => !droppedItems.has(item.ref));
  const kept = new Set(items.map((item) => item.ref));
  return {
    ...plan,
    items,
    relations: plan.relations.filter((r) => kept.has(r.itemRef) && kept.has(r.relatedRef)),
    risks: plan.risks
      .filter((_, index) => !droppedRisks.has(index))
      .map((risk) => ({
        ...risk,
        linkedItemRef: risk.linkedItemRef && kept.has(risk.linkedItemRef) ? risk.linkedItemRef : null,
      })),
  };
};

const toggled = <T,>(set: Set<T>, value: T) => {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-1.5 border-t border-subtle pt-3">
    <h4 className="text-11 font-semibold tracking-wide text-tertiary uppercase">{title}</h4>
    {children}
  </section>
);

/**
 * A proposed plan. Nothing changes in the workspace until Apply: before that the person can rename
 * the project, untick items and risks, change priorities and add tasks. After Apply it locks and
 * links to what was made.
 */
export function PlanCard({
  slug,
  summary,
  stepsExplained,
  plan,
  execution,
  applying,
  onChange,
  onApply,
}: {
  slug: string;
  summary: string;
  stepsExplained?: string[];
  plan: TAiAgentPlan;
  execution?: TAiAgentExecutionResult;
  applying: boolean;
  onChange: (plan: TAiAgentPlan) => void;
  onApply: (plan: TAiAgentPlan) => void;
}) {
  const [droppedItems, setDroppedItems] = useState<Set<string>>(new Set());
  const [droppedRisks, setDroppedRisks] = useState<Set<number>>(new Set());
  const [newTask, setNewTask] = useState("");
  const applied = Boolean(execution);
  const { project } = plan;
  const creating = project.mode === "create";
  const isPrivate = project.mode === "create" && project.network === 0;
  const finalPlan = keptPlan(plan, droppedItems, droppedRisks);

  const edit = (change: Partial<TAiAgentPlan>) => {
    if (!applied) onChange({ ...plan, ...change });
  };

  const addTask = () => {
    const name = newTask.trim();
    if (!name) return;
    edit({
      items: [
        ...plan.items,
        {
          ref: `p${plan.items.length + 1}`,
          name,
          description: name,
          description_html: `<p>${escapeHtml(name)}</p>`,
          priority: "medium",
          labels: [],
          target_date: null,
        },
      ],
    });
    setNewTask("");
  };

  return (
    <div className="space-y-3 rounded-lg border border-subtle bg-layer-1 p-4 text-13">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {creating && !applied ? (
            <input
              type="text"
              value={plan.project.name}
              aria-label="Project name"
              onChange={(e) => edit({ project: { ...plan.project, name: e.target.value } })}
              className="max-w-[280px] min-w-0 rounded-md border border-subtle bg-surface-1 px-2 py-1 text-14 font-semibold text-primary outline-none focus:border-accent-strong"
            />
          ) : (
            <span className="text-14 font-semibold text-primary">{plan.project.name}</span>
          )}
          <span className="font-mono shrink-0 rounded-sm bg-layer-2 px-1.5 py-0.5 text-11 text-tertiary">
            {plan.project.identifier}
          </span>
        </div>
        {applied ? (
          <span className="inline-flex items-center gap-1 text-12 font-medium text-success-primary">
            <Check className="size-3.5" aria-hidden="true" />
            Applied
          </span>
        ) : (
          <Button type="button" variant="primary" size="base" disabled={applying} onClick={() => onApply(finalPlan)}>
            {applying ? "Applying…" : "Apply plan"}
          </Button>
        )}
      </div>

      <p className="text-12 text-secondary">{summary}</p>

      <div className="flex flex-wrap items-center gap-1.5">
        {creating && (
          <button
            type="button"
            disabled={applied}
            onClick={() => project.mode === "create" && edit({ project: { ...project, network: isPrivate ? 2 : 0 } })}
            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2 py-1 text-11 text-secondary hover:text-primary"
          >
            {isPrivate ? (
              <Lock className="size-3" aria-hidden="true" />
            ) : (
              <Users className="size-3" aria-hidden="true" />
            )}
            {isPrivate ? "Private project" : "Everyone in the workspace"}
          </button>
        )}
        <button
          type="button"
          disabled={applied}
          onClick={() => edit({ cycle: plan.cycle ? null : starterCycle() })}
          className={cn(
            "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-11 transition-colors",
            plan.cycle
              ? "border-accent-strong bg-accent-subtle text-accent-primary"
              : "border-subtle bg-surface-1 text-tertiary hover:text-primary"
          )}
        >
          <Calendar className="size-3" aria-hidden="true" />
          {plan.cycle ? `${plan.cycle.name}: ${plan.cycle.start_date} to ${plan.cycle.end_date}` : "Add a first cycle"}
        </button>
      </div>

      <Section title={`Work items (${finalPlan.items.length})`}>
        {plan.items.map((item) => {
          const kept = !droppedItems.has(item.ref);
          return (
            <div
              key={item.ref}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-layer-2",
                !kept && "opacity-50"
              )}
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={kept}
                  disabled={applied}
                  onChange={() => setDroppedItems((prev) => toggled(prev, item.ref))}
                  className="size-3.5 rounded border-strong"
                />
                <span className="truncate text-primary">{item.name}</span>
              </label>
              <select
                aria-label={`Priority of ${item.name}`}
                value={item.priority}
                disabled={applied}
                onChange={(e) =>
                  edit({
                    items: plan.items.map((i) =>
                      i.ref === item.ref ? { ...i, priority: e.target.value as TAiPriority } : i
                    ),
                  })
                }
                className={cn(
                  "shrink-0 rounded-sm border border-subtle bg-surface-1 px-1.5 py-0.5 text-11 capitalize outline-none disabled:border-transparent disabled:bg-transparent",
                  PRIORITY_TONE[item.priority] ?? "text-tertiary"
                )}
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        {!applied && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addTask();
            }}
            className="flex items-center gap-1.5 pt-1"
          >
            <input
              type="text"
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              placeholder="Add another work item…"
              aria-label="New work item"
              className="h-7 flex-1 rounded-md border border-subtle bg-surface-1 px-2 text-12 text-primary outline-none focus:border-accent-strong"
            />
            <Button type="submit" variant="secondary" size="sm" disabled={!newTask.trim()} prependIcon={<Plus />}>
              Add
            </Button>
          </form>
        )}
      </Section>

      {finalPlan.relations.length > 0 && (
        <Section title="Links between items">
          {finalPlan.relations.map((relation) => {
            const name = (ref: string) => plan.items.find((i) => i.ref === ref)?.name ?? ref;
            return (
              <p key={`${relation.type}:${relation.itemRef}:${relation.relatedRef}`} className="text-12 text-secondary">
                <span className="text-primary">{name(relation.itemRef)}</span>{" "}
                {relation.type === "blocked_by" ? "is blocked by" : "relates to"}{" "}
                <span className="text-primary">{name(relation.relatedRef)}</span>
              </p>
            );
          })}
        </Section>
      )}

      {plan.risks.length > 0 && (
        <Section title="Risks">
          {plan.risks.map((risk, index) => (
            <label
              key={risk.title}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-layer-2",
                droppedRisks.has(index) && "opacity-50"
              )}
            >
              <span className="flex min-w-0 items-center gap-2 text-primary">
                <input
                  type="checkbox"
                  checked={!droppedRisks.has(index)}
                  disabled={applied}
                  onChange={() => setDroppedRisks((prev) => toggled(prev, index))}
                  className="size-3.5 rounded border-strong"
                />
                <ShieldAlert className="size-3.5 shrink-0 text-warning-primary" aria-hidden="true" />
                <span className="truncate">{risk.title}</span>
              </span>
              <span className="shrink-0 text-11 text-tertiary">
                {risk.likelihood} likelihood · {risk.impact} impact
              </span>
            </label>
          ))}
        </Section>
      )}

      {(plan.digitalPm?.enabled || (plan.automations?.length ?? 0) > 0) && (
        <Section title="Also set up">
          {plan.digitalPm?.enabled && (
            <p className="text-12 text-primary">Digital PM check-ins ({plan.digitalPm.cadence ?? "daily"})</p>
          )}
          {plan.automations?.map((rule) => (
            <p key={rule.name} className="text-12 text-primary">
              Automation: {rule.name} <span className="text-tertiary">({rule.actions.length} actions)</span>
            </p>
          ))}
        </Section>
      )}

      {!applied && stepsExplained && stepsExplained.length > 0 && (
        <ul className="list-disc space-y-0.5 border-t border-subtle pt-3 pl-4 text-11 text-tertiary">
          {stepsExplained.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      )}

      {execution && (
        <div className="flex flex-wrap gap-4 border-t border-subtle pt-3 text-12">
          {[
            { label: "Open work items", href: `/${slug}/projects/${execution.project.id}/issues/` },
            ...(execution.createdCycle
              ? [
                  {
                    label: `Open ${execution.createdCycle.name}`,
                    href: `/${slug}/projects/${execution.project.id}/cycles/`,
                  },
                ]
              : []),
            { label: "Add members", href: `/${slug}/settings/projects/${execution.project.id}/members/` },
          ].map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="inline-flex items-center gap-1 font-medium text-accent-primary hover:underline"
            >
              {link.label}
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
