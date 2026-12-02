// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import React, { useCallback, useEffect, useState } from "react";
import { Bot, ChevronDown, Loader2, Play } from "lucide-react";
import { Button, ToggleSwitch } from "@plane/ui";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { cn } from "@plane/utils";
import type { TDigitalPmConfig, TDigitalPmRunReport } from "@/edge/session";
import { automationService } from "@/services/automation.service";

const ACTION_KIND_LABEL: Record<string, string> = {
  created_task: "Created task",
  risk_mitigation: "Risk mitigation",
  assigned: "Assigned",
  escalated: "Escalated",
  closed_parent: "Closed parent",
  closed_stale: "Closed stale",
  triaged_intake: "Triaged intake",
};

/**
 * Digital PM Autopilot panel: lets teams configure and trigger an autonomous PM sweep that creates
 * missing sub-tasks and risk mitigations, balances assignments, escalates overdue work, and closes
 * completed parents or long-stale backlog items when a PM is unavailable.
 */
export function DigitalPmPanel({
  workspaceSlug,
  projectId,
  canEdit,
  onSweepCompleted,
}: {
  workspaceSlug: string;
  projectId: string;
  canEdit: boolean;
  onSweepCompleted?: () => void;
}) {
  const [config, setConfig] = useState<TDigitalPmConfig | null>(null);
  const [runs, setRuns] = useState<TDigitalPmRunReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [showActions, setShowActions] = useState(false);

  const load = useCallback(async () => {
    if (!workspaceSlug || !projectId) return;
    setLoading(true);
    try {
      const data = await automationService.getDigitalPm(workspaceSlug, projectId);
      setConfig(data.config);
      setRuns(data.runs);
    } catch {
      setConfig(null);
      setRuns([]);
    } finally {
      setLoading(false);
    }
  }, [workspaceSlug, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchConfig = async (patch: Partial<TDigitalPmConfig>) => {
    if (!canEdit || !config || saving) return;
    setSaving(true);
    try {
      const updated = await automationService.updateDigitalPm(workspaceSlug, projectId, patch);
      setConfig(updated.config);
      setRuns(updated.runs);
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not update Digital PM settings" });
    } finally {
      setSaving(false);
    }
  };

  const runNow = async () => {
    if (!canEdit || running) return;
    setRunning(true);
    try {
      const res = await automationService.runDigitalPm(workspaceSlug, projectId);
      setConfig(res.config);
      setRuns(res.runs);
      setShowActions(res.report.actions.length > 0);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Digital PM sweep complete",
        message: res.report.summary,
      });
      onSweepCompleted?.();
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Digital PM run failed" });
    } finally {
      setRunning(false);
    }
  };

  if (loading || !config) {
    return (
      <section className="mt-6 rounded-lg border border-subtle bg-surface-1 p-5 text-13 text-tertiary">
        Loading Digital PM settings…
      </section>
    );
  }

  const latest = runs[0];

  const capabilityItems: { key: keyof TDigitalPmConfig; label: string }[] = [
    { key: "autoCreateSubtasks", label: "Create missing sub-tasks & risk mitigations" },
    { key: "autoAssignUnowned", label: "Auto-assign unowned tasks" },
    { key: "escalateOverdue", label: "Escalate overdue items" },
    { key: "autoCloseParentOnDone", label: "Close completed parents" },
    { key: "autoTriageIntake", label: "Auto-triage Intake" },
  ];

  return (
    <section className="mt-6 space-y-4 rounded-lg border border-subtle bg-surface-1 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-accent-primary" aria-hidden />
            <h2 className="text-15 font-semibold text-primary">Digital PM</h2>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-11 font-medium",
                config.enabled ? "bg-accent-primary/15 text-accent-primary" : "bg-layer-2 text-tertiary"
              )}
            >
              {config.enabled ? `Autopilot (${config.cadence})` : "Manual only"}
            </span>
          </div>
          <p className="text-13 text-secondary">
            Runs like an acting PM when no PM is around — breaks down large tasks, links risk mitigations, balances
            assignments, escalates overdue work, and closes finished or stale items.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Digital PM cadence"
              value={config.cadence}
              disabled={saving}
              onChange={(e) => void patchConfig({ cadence: e.target.value as "daily" | "weekly" })}
              className="h-8 rounded-md border border-subtle bg-layer-1 px-2.5 text-12 text-primary outline-none"
            >
              <option value="daily">Daily autopilot</option>
              <option value="weekly">Weekly autopilot</option>
            </select>

            <div className="flex items-center gap-2 text-12 text-secondary">
              <span>Autopilot</span>
              <ToggleSwitch
                value={config.enabled}
                onChange={() => void patchConfig({ enabled: !config.enabled })}
                label="Digital PM autopilot"
                size="sm"
                disabled={saving}
              />
            </div>

            <Button type="button" variant="primary" size="sm" disabled={running} onClick={() => void runNow()}>
              {running ? (
                <>
                  <Loader2 className="mr-1 inline size-3.5 animate-spin" />
                  Running...
                </>
              ) : (
                <>
                  <Play className="mr-1 inline size-3.5" />
                  Run Digital PM now
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {/* Capability switches + stale threshold */}
      <div className="flex flex-wrap items-center gap-2">
        {capabilityItems.map((cap) => {
          const active = Boolean(config[cap.key]);
          return (
            <button
              key={cap.key}
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void patchConfig({ [cap.key]: !active })}
              className={cn(
                "rounded-md border px-2.5 py-1 text-12 transition-colors disabled:opacity-70",
                active
                  ? "border-accent-primary/40 bg-accent-primary/10 text-primary"
                  : "border-subtle bg-layer-1 text-tertiary hover:text-secondary"
              )}
            >
              {cap.label}
            </button>
          );
        })}

        <label className="flex items-center gap-1.5 rounded-md border border-subtle bg-layer-1 px-2.5 py-1 text-12 text-secondary">
          <span>Auto-close stale after</span>
          <input
            type="number"
            min={0}
            max={365}
            aria-label="Days before closing stale backlog items"
            disabled={!canEdit || saving}
            value={config.autoCloseStaleDays}
            onChange={(e) => {
              const nextDays = Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0)));
              setConfig((prev) => (prev ? { ...prev, autoCloseStaleDays: nextDays } : prev));
            }}
            onBlur={() => void patchConfig({ autoCloseStaleDays: config.autoCloseStaleDays })}
            className="w-12 rounded border border-subtle bg-surface-1 px-1.5 py-0.5 text-center text-12 text-primary outline-none"
          />
          <span>days</span>
        </label>
      </div>

      {/* Latest Digital PM report */}
      {latest && (
        <div className="rounded-md border border-subtle bg-layer-1 px-3.5 py-2.5 text-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-primary">{latest.summary}</span>
            <div className="flex items-center gap-3 text-tertiary">
              <span>{new Date(latest.ranAt).toLocaleString()}</span>
              {latest.actions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowActions((v) => !v)}
                  className="inline-flex items-center gap-1 font-medium text-accent-primary hover:underline"
                >
                  {latest.actions.length} changes
                  <ChevronDown className={cn("size-3.5 transition-transform", showActions && "rotate-180")} />
                </button>
              )}
            </div>
          </div>

          {showActions && latest.actions.length > 0 && (
            <div className="mt-2.5 divide-y divide-subtle border-t border-subtle pt-1.5">
              {latest.actions.map((act) => (
                <div
                  key={`${act.kind}-${act.itemId}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded bg-surface-1 px-1.5 py-0.5 text-11 font-medium text-secondary">
                      {ACTION_KIND_LABEL[act.kind] ?? act.kind}
                    </span>
                    <span className="font-mono text-11 text-tertiary">{act.key}</span>
                    <span className="truncate text-primary">{act.title}</span>
                  </div>
                  <span className="text-11 text-tertiary">{act.detail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
