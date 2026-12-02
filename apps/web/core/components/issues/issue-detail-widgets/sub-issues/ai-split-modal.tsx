/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { GitBranch, Loader2 } from "lucide-react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TIssuePriorities, TIssueServiceType } from "@plane/types";
import { EIssuesStoreType } from "@plane/types";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import type { TAiSplitTask } from "@/edge/session";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useIssues } from "@/hooks/store/use-issues";
import { useProjectState } from "@/hooks/store/use-project-state";
import { AIService } from "@/services/ai.service";

const aiService = new AIService();
const PRIORITIES: TIssuePriorities[] = ["urgent", "high", "medium", "low", "none"];

type Props = {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  parentId: string;
  issueServiceType: TIssueServiceType;
};

type TDraftRow = TAiSplitTask & { id: string; selected: boolean };

export function AiSplitSubIssuesModal({ isOpen, onClose, projectId, parentId, issueServiceType }: Props) {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const {
    issues: { createIssue },
  } = useIssues(EIssuesStoreType.PROJECT);
  const { fetchSubIssues } = useIssueDetail(issueServiceType);
  const { getProjectStates } = useProjectState();

  const [instruction, setInstruction] = useState("");
  const [tasks, setTasks] = useState<TDraftRow[]>([]);
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async (customInstruction?: string) => {
    if (!slug || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await aiService.splitWorkItem(slug, projectId, parentId, {
        instruction: (customInstruction ?? instruction).trim() || undefined,
      });
      const rows: TDraftRow[] = [];
      for (const t of res.tasks ?? []) {
        rows.push({
          id: crypto.randomUUID(),
          name: t.name,
          description_html: t.description_html,
          priority: t.priority,
          selected: true,
        });
      }
      setTasks(rows);
    } catch (err) {
      const e = err as { detail?: string; error?: string } | undefined;
      const raw = e?.detail ?? e?.error;
      const msg =
        !raw || raw === "internal_error"
          ? "Assistant is unavailable in this environment. Check your model configuration or try again."
          : raw;
      setError(msg);
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Break down failed",
        message: msg,
      });
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (isOpen && slug && tasks.length === 0 && !generating) {
      void handleGenerate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, parentId]);

  const handleClose = () => {
    if (creating) return;
    setTasks([]);
    setInstruction("");
    onClose();
  };

  const selectedTasks = tasks.filter((t) => t.selected && t.name.trim());

  const handleCreateSelected = async () => {
    if (!slug || selectedTasks.length === 0 || creating) return;
    setCreating(true);
    try {
      const states = getProjectStates(projectId) ?? [];
      const defaultState = states.find((s) => s.default) ?? states[0];
      for (const task of selectedTasks) {
        // Create sequentially to preserve order and sequence numbering.
        // oxlint-disable-next-line no-await-in-loop
        await createIssue(slug, projectId, {
          name: task.name.trim(),
          description_html: task.description_html || "<p></p>",
          priority: task.priority,
          parent_id: parentId,
          ...(defaultState ? { state_id: defaultState.id } : {}),
        });
      }
      await fetchSubIssues(slug, projectId, parentId);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Sub-items created",
        message: `Added ${selectedTasks.length} sub-item${selectedTasks.length === 1 ? "" : "s"}.`,
      });
      setTasks([]);
      setInstruction("");
      onClose();
    } catch {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Break down failed",
        message: "Could not create all sub-items.",
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={handleClose} position={EModalPosition.CENTER} width={EModalWidth.XXL}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="grid size-8 shrink-0 place-items-center rounded-md border border-subtle bg-layer-1 text-accent-primary">
              <GitBranch className="size-4" aria-hidden="true" />
            </div>
            <h3 className="text-16 font-semibold text-primary">Break down into sub-items</h3>
          </div>
          <Button type="button" variant="ghost" size="base" onClick={handleClose} disabled={creating}>
            Close
          </Button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerate();
          }}
          className="flex flex-wrap items-center gap-2 sm:flex-nowrap"
        >
          <input
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Optional hint (e.g. separate backend migration, UI, and tests)"
            aria-label="Breakdown instructions"
            className="h-9 min-w-[200px] flex-1 rounded-md border border-subtle bg-surface-1 px-3 text-13 text-primary transition-colors placeholder:text-placeholder focus-visible:border-accent-strong focus-visible:ring-2 focus-visible:ring-accent-strong/20 focus-visible:outline-none"
          />
          <Button type="submit" variant="secondary" size="lg" disabled={generating || creating}>
            {generating ? (
              <span className="inline-flex items-center gap-1">
                <Loader2 className="size-3.5 animate-spin" />
                Generating…
              </span>
            ) : (
              "Regenerate"
            )}
          </Button>
        </form>

        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {generating && tasks.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-13 text-tertiary">
              <Loader2 className="size-4 animate-spin" />
              Breaking down into sub-items…
            </div>
          ) : error && tasks.length === 0 ? (
            <div className="flex flex-col items-start gap-2.5 rounded-md border border-danger-subtle bg-danger-subtle p-3">
              <p className="text-13 text-danger-primary" role="alert">
                {error}
              </p>
              <Button type="button" variant="secondary" size="base" onClick={() => void handleGenerate()}>
                Try again
              </Button>
            </div>
          ) : tasks.length === 0 ? (
            <p className="py-6 text-center text-13 text-tertiary">
              Enter an optional hint and click Regenerate to propose sub-items.
            </p>
          ) : (
            tasks.map((task) => (
              <div
                key={task.id}
                className="flex items-center gap-2 rounded-md border border-subtle bg-layer-1 px-3 py-2"
              >
                <input
                  type="checkbox"
                  checked={task.selected}
                  onChange={(e) =>
                    setTasks((prev) => prev.map((r) => (r.id === task.id ? { ...r, selected: e.target.checked } : r)))
                  }
                  aria-label={`Select sub-item ${task.name}`}
                  className="accent-accent-primary size-4 shrink-0 rounded"
                />
                <input
                  type="text"
                  value={task.name}
                  onChange={(e) =>
                    setTasks((prev) => prev.map((r) => (r.id === task.id ? { ...r, name: e.target.value } : r)))
                  }
                  aria-label="Sub-item title"
                  className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-0.5 text-13 text-primary focus-visible:bg-surface-1 focus-visible:ring-2 focus-visible:ring-accent-strong/20 focus-visible:outline-none"
                />
                <select
                  value={task.priority}
                  onChange={(e) =>
                    setTasks((prev) =>
                      prev.map((r) =>
                        r.id === task.id ? { ...r, priority: e.target.value as TAiSplitTask["priority"] } : r
                      )
                    )
                  }
                  className="appearance-none rounded border border-subtle bg-surface-1 py-1 pr-7 pl-2 text-11 text-primary"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-subtle pt-3">
          <Button type="button" variant="secondary" size="base" onClick={handleClose} disabled={creating}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="base"
            disabled={selectedTasks.length === 0 || generating || creating}
            onClick={() => void handleCreateSelected()}
          >
            {creating ? "Creating…" : `Create ${selectedTasks.length} sub-item${selectedTasks.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      </div>
    </ModalCore>
  );
}
