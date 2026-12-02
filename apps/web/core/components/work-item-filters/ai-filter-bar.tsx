/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useState } from "react";
import { ListFilter, Loader2, X } from "lucide-react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { IWorkItemFilterInstance } from "@plane/shared-state";
import type { TWorkItemFilterExpression } from "@plane/types";
import { AIService } from "@/services/ai.service";

const aiService = new AIService();

type Props = {
  workspaceSlug: string;
  projectId: string;
  filter: IWorkItemFilterInstance;
};

/** Natural-language filter bar ("Ask instead of filtering": translates prose into rich_filters). */
export function AiFilterBar({ workspaceSlug, projectId, filter }: Props) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeSummary, setActiveSummary] = useState<string | null>(null);

  const applyNaturalFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    try {
      const res = await aiService.parseAiFilter(workspaceSlug, projectId, trimmed);
      filter.resetExpression(res.rich_filters as TWorkItemFilterExpression, false);
      setActiveSummary(res.summary);
    } catch (error) {
      const err = error as { detail?: string; error?: string } | undefined;
      const raw = err?.detail ?? err?.error;
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Filter unavailable",
        message:
          !raw || raw === "internal_error"
            ? "Assistant is unavailable in this environment. Use the Filters menu instead."
            : raw,
      });
    } finally {
      setLoading(false);
    }
  };

  const clearAiFilter = () => {
    setQuery("");
    setActiveSummary(null);
    filter.resetExpression({}, false);
  };

  return (
    <form
      onSubmit={(e) => void applyNaturalFilter(e)}
      className="flex flex-wrap items-center gap-2 border-b border-subtle bg-surface-1 px-4 py-2"
    >
      <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-md border border-subtle bg-layer-1 px-2.5 py-1 transition-colors focus-within:border-accent-strong focus-within:bg-surface-1 focus-within:ring-2 focus-within:ring-accent-strong/20">
        <ListFilter className="size-3.5 shrink-0 text-tertiary" aria-hidden="true" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='Filter with plain text (e.g. "show me Priya overdue bugs")'
          aria-label="Filter work items with plain text"
          data-inline-input
          className="min-w-0 flex-1 border-0 bg-transparent text-12 text-primary placeholder:text-placeholder focus:outline-none focus-visible:outline-none"
        />
      </div>
      {activeSummary && (
        <span className="inline-flex items-center gap-1 rounded-md border border-accent-subtle bg-accent-subtle px-2 py-0.5 text-11 font-medium text-accent-primary">
          {activeSummary}
          <button
            type="button"
            onClick={clearAiFilter}
            aria-label="Clear filter query"
            className="grid size-5 place-items-center rounded text-accent-primary hover:bg-accent-subtle-hover"
          >
            <X className="size-3" />
          </button>
        </span>
      )}
      <Button type="submit" variant="secondary" size="lg" disabled={!query.trim() || loading}>
        {loading ? (
          <span className="inline-flex items-center gap-1">
            <Loader2 className="size-3.5 animate-spin" />
            Filtering…
          </span>
        ) : (
          "Filter"
        )}
      </Button>
    </form>
  );
}
