/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useEffect, useState } from "react";
import { Check, Copy, FileText, Loader2 } from "lucide-react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { copyTextToClipboard } from "@plane/utils";
import type { TAiCycleWrapUpResult, TAiWeeklyRecapResult } from "@/edge/session";
import { AIService } from "@/services/ai.service";

const aiService = new AIService();

type TSummaryProps =
  | {
      mode: "weekly-recap";
      isOpen: boolean;
      onClose: () => void;
      workspaceSlug: string;
      projectId: string;
    }
  | {
      mode: "cycle-wrap-up";
      isOpen: boolean;
      onClose: () => void;
      workspaceSlug: string;
      projectId: string;
      cycleId: string;
      cycleName?: string;
    };

/** Renders plain Markdown lines (headings and bullets) without HTML injection. */
function MarkdownSummary({ markdown }: { markdown: string }) {
  const blocks: { key: string; isList: boolean; lines: { key: string; text: string; isHeading: boolean }[] }[] = [];
  let seq = 0;
  for (const rawBlock of markdown.trim().split(/\n{2,}/)) {
    const rawLines = rawBlock.split("\n").filter((l) => l.trim() !== "");
    if (rawLines.length === 0) continue;
    const isList = rawLines.every((l) => /^\s*[-*•] /.test(l));
    blocks.push({
      key: `block-${seq++}`,
      isList,
      lines: rawLines.map((line) => {
        const heading = !isList ? /^#{1,3}\s+(.+)$/.exec(line) : null;
        return {
          key: `line-${seq++}`,
          text: isList ? line.replace(/^\s*[-*•]\s*/, "") : heading ? heading[1]! : line,
          isHeading: Boolean(heading),
        };
      }),
    });
  }

  return (
    <div className="space-y-3 text-13 leading-relaxed text-secondary">
      {blocks.map((block) =>
        block.isList ? (
          <ul key={block.key} className="list-disc space-y-1 pl-5">
            {block.lines.map((line) => (
              <li key={line.key}>{line.text}</li>
            ))}
          </ul>
        ) : (
          <div key={block.key} className="space-y-1">
            {block.lines.map((line) =>
              line.isHeading ? (
                <h4 key={line.key} className="pt-1 text-14 font-semibold text-primary">
                  {line.text}
                </h4>
              ) : (
                <p key={line.key}>{line.text}</p>
              )
            )}
          </div>
        )
      )}
    </div>
  );
}

export function AiSummaryModal(props: TSummaryProps) {
  const { mode, isOpen, onClose, workspaceSlug, projectId } = props;
  const cycleId = mode === "cycle-wrap-up" ? props.cycleId : undefined;
  const cycleName = mode === "cycle-wrap-up" ? props.cycleName : undefined;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recap, setRecap] = useState<TAiWeeklyRecapResult | null>(null);
  const [wrapUp, setWrapUp] = useState<TAiCycleWrapUpResult | null>(null);
  const [copied, setCopied] = useState(false);

  const loadSummary = async () => {
    if (!workspaceSlug || !projectId || loading) return;
    setLoading(true);
    setError(null);
    try {
      if (mode === "weekly-recap") {
        setRecap(await aiService.weeklyRecap(workspaceSlug, projectId));
      } else if (cycleId) {
        setWrapUp(await aiService.cycleWrapUp(workspaceSlug, projectId, cycleId));
      }
    } catch (err) {
      const e = err as { detail?: string; error?: string } | undefined;
      const raw = e?.detail ?? e?.error;
      setError(
        !raw || raw === "internal_error"
          ? "Assistant is unavailable in this environment. Check your model configuration or try again."
          : raw
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setRecap(null);
      setWrapUp(null);
      setError(null);
      setCopied(false);
      return;
    }
    void loadSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, projectId, cycleId]);

  const markdown = mode === "weekly-recap" ? (recap?.markdown ?? "") : (wrapUp?.markdown ?? "");

  const handleCopy = async () => {
    if (!markdown) return;
    try {
      await copyTextToClipboard(markdown);
      setCopied(true);
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied Markdown summary" });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Copy failed" });
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.CENTER} width={EModalWidth.XXL}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid size-8 shrink-0 place-items-center rounded-md border border-subtle bg-layer-1 text-accent-primary">
              <FileText className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-16 font-semibold text-primary">
                {mode === "weekly-recap" ? "Weekly project recap" : `Cycle wrap-up${cycleName ? `: ${cycleName}` : ""}`}
              </h3>
              {recap && (
                <p className="text-11 text-tertiary">
                  {recap.periodStart} to {recap.periodEnd}
                </p>
              )}
              {wrapUp && (
                <p className="text-11 text-tertiary">
                  {wrapUp.cycle.start_date ?? "?"} to {wrapUp.cycle.end_date ?? "?"}
                </p>
              )}
            </div>
          </div>
          <Button type="button" variant="secondary" size="base" onClick={() => void loadSummary()} disabled={loading}>
            Regenerate
          </Button>
        </div>

        {recap && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Completed</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">
                {recap.stats.completedThisWeek}
              </div>
            </div>
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Created</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">
                {recap.stats.createdThisWeek}
              </div>
            </div>
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">In progress</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">
                {recap.stats.inProgressCount}
              </div>
            </div>
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Overdue</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">{recap.stats.overdueCount}</div>
            </div>
          </div>
        )}

        {wrapUp && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Completion</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">
                {wrapUp.stats.completionRate}%
              </div>
            </div>
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Completed</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">
                {wrapUp.stats.completedCount}
              </div>
            </div>
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Carry-over</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">
                {wrapUp.stats.carryOverCount}
              </div>
            </div>
            <div className="rounded-md border border-subtle bg-layer-1 p-3">
              <div className="text-11 font-medium text-tertiary">Total items</div>
              <div className="mt-0.5 text-18 font-semibold text-primary tabular-nums">{wrapUp.stats.totalItems}</div>
            </div>
          </div>
        )}

        <div className="max-h-80 overflow-y-auto rounded-md border border-subtle bg-surface-2 p-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-13 text-tertiary">
              <Loader2 className="size-4 animate-spin" />
              Writing summary from project activity…
            </div>
          ) : error ? (
            <div className="flex flex-col items-start gap-2.5 rounded-md border border-danger-subtle bg-danger-subtle p-3">
              <p className="text-13 text-danger-primary" role="alert">
                {error}
              </p>
              <Button type="button" variant="secondary" size="base" onClick={() => void loadSummary()}>
                Try again
              </Button>
            </div>
          ) : markdown ? (
            <MarkdownSummary markdown={markdown} />
          ) : (
            <p className="py-6 text-center text-13 text-tertiary">No summary details are available for this period.</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="secondary" size="base" onClick={() => void handleCopy()} disabled={!markdown}>
            {copied ? (
              <span className="inline-flex items-center gap-1">
                <Check className="size-3.5" /> Copied
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Copy className="size-3.5" /> Copy Markdown
              </span>
            )}
          </Button>
          <Button type="button" variant="primary" size="base" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </ModalCore>
  );
}
