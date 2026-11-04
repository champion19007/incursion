/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import type { TIssue, TIssuesResponse } from "@plane/types";
import type { TCachedIssue, TViewSkeleton } from "./types";

type TGroup = { results: unknown; total_results: number };

const isGroupMap = (value: unknown): value is Record<string, TGroup> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Stable cache key for a view: the request parameters minus the cursor, keys sorted. */
export const buildViewKey = (params: Record<string, unknown> | undefined): string => {
  const entries = sortBy(
    Object.entries(params ?? {}).filter(([key, value]) => key !== "cursor" && value !== undefined),
    ([key]) => key
  );
  return JSON.stringify(entries);
};

/**
 * Splits a list response into a skeleton (structure with ids only) and the work item rows.
 * Handles flat, grouped and sub-grouped responses.
 */
export const toViewSkeleton = (response: TIssuesResponse): { skeleton: TViewSkeleton; issues: TCachedIssue[] } => {
  const issues: TCachedIssue[] = [];
  const idsOf = (list: unknown): string[] =>
    (Array.isArray(list) ? (list as TIssue[]) : []).map((issue) => {
      issues.push(issue as TCachedIssue);
      return issue.id;
    });

  const mapGroups = (groups: Record<string, TGroup>, depth: number): Record<string, TGroup> =>
    Object.fromEntries(
      Object.entries(groups).map(([groupId, group]) => [
        groupId,
        {
          ...group,
          results:
            depth === 0 && isGroupMap(group?.results)
              ? mapGroups(group.results as Record<string, TGroup>, 1)
              : idsOf(group?.results),
        },
      ])
    );

  const results = response.results;
  const skeletonResults = Array.isArray(results) ? idsOf(results) : isGroupMap(results) ? mapGroups(results, 0) : [];
  return { skeleton: { ...response, results: skeletonResults }, issues };
};

/**
 * Rebuilds a list response from a skeleton and the current rows. Ids without a row
 * (deleted or no longer visible) are dropped and the counts reduced accordingly.
 */
export const fromViewSkeleton = (
  skeleton: TViewSkeleton,
  rowsById: Map<string, TCachedIssue>
): { response: TIssuesResponse; missing: number } => {
  let missing = 0;
  const rowsFor = (ids: unknown): { rows: TIssue[]; dropped: number } => {
    const list = Array.isArray(ids) ? (ids as string[]) : [];
    const rows = list.map((id) => rowsById.get(id)).filter((row): row is TCachedIssue => !!row) as TIssue[];
    return { rows, dropped: list.length - rows.length };
  };

  const rebuildGroups = (groups: Record<string, TGroup>, depth: number): Record<string, TGroup> =>
    Object.fromEntries(
      Object.entries(groups).map(([groupId, group]) => {
        if (depth === 0 && isGroupMap(group?.results)) {
          return [groupId, { ...group, results: rebuildGroups(group.results as Record<string, TGroup>, 1) }];
        }
        const { rows, dropped } = rowsFor(group?.results);
        missing += dropped;
        return [
          groupId,
          { ...group, results: rows, total_results: Math.max(0, (group?.total_results ?? 0) - dropped) },
        ];
      })
    );

  const results = skeleton.results;
  let rebuilt: TIssuesResponse["results"];
  if (Array.isArray(results)) {
    const { rows, dropped } = rowsFor(results);
    missing += dropped;
    rebuilt = rows;
  } else if (isGroupMap(results)) {
    rebuilt = rebuildGroups(results, 0) as TIssuesResponse["results"];
  } else {
    rebuilt = [];
  }

  const total = Math.max(0, (skeleton.total_count ?? 0) - missing);
  return {
    response: { ...skeleton, results: rebuilt, total_count: total, total_results: total } as TIssuesResponse,
    missing,
  };
};

/** Every work item id referenced by a skeleton. */
export const skeletonIssueIds = (skeleton: TViewSkeleton): string[] => {
  const ids: string[] = [];
  const walk = (value: unknown, depth: number) => {
    if (Array.isArray(value)) ids.push(...(value as string[]));
    else if (isGroupMap(value) && depth < 2)
      Object.values(value).forEach((group) => walk((group as TGroup)?.results, depth + 1));
  };
  walk(skeleton.results, 0);
  return ids;
};
