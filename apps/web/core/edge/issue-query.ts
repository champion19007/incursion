/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The project work-item list, answered from the local copy: the same filters, grouping and
// ordering parameters the UI sends to the API, applied in memory. Everything is returned in
// one page; projects are small enough that paging locally would only add code.

import type { TWorkItem } from "./mappers";

type TParams = Record<string, string | undefined>;

const NONE = "None";
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

/** Values of an item for a filter property or a group key; an empty list means "None". */
const valuesOf = (item: TWorkItem, property: string): string[] => {
  switch (property) {
    case "state_id":
      return item.state_id ? [item.state_id] : [];
    case "state_group":
    case "state__group":
      return item.state__group ? [item.state__group] : [];
    case "priority":
      return [item.priority];
    case "label_id":
    case "labels__id":
      return item.label_ids;
    case "assignee_id":
    case "assignees__id":
      return item.assignee_ids;
    case "created_by_id":
    case "created_by":
      return [item.created_by];
    case "project_id":
      return item.project_id ? [item.project_id] : [];
    case "start_date":
      return item.start_date ? [item.start_date] : [];
    case "target_date":
      return item.target_date ? [item.target_date] : [];
    case "created_at":
      return [item.created_at.slice(0, 10)];
    case "updated_at":
      return [item.updated_at.slice(0, 10)];
    case "cycle_id":
      return item.cycle_id ? [item.cycle_id] : [];
    case "section_id":
      return item.section_id ? [item.section_id] : [];
    case "module_id":
    case "issue_module__module_id":
      return item.module_ids;
    // Not on edge yet: mentions, subscribers. No item has a value.
    default:
      return [];
  }
};

const GROUPABLE = new Set([
  "state_id",
  "state__group",
  "priority",
  "labels__id",
  "assignees__id",
  "created_by",
  "project_id",
  "target_date",
  "cycle_id",
  "issue_module__module_id",
  "section_id",
]);

const groupsOf = (item: TWorkItem, groupBy: string): string[] => {
  const values = valuesOf(item, groupBy);
  return values.length > 0 ? values : [NONE];
};

// Filters

type TCondition = Record<string, unknown>;

const matches = (item: TWorkItem, key: string, raw: unknown): boolean => {
  const separator = key.lastIndexOf("__");
  if (separator < 0) return true;
  const property = key.slice(0, separator);
  const operator = key.slice(separator + 2);
  const values = valuesOf(item, property);
  const wanted = String(raw)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  switch (operator) {
    case "in":
      return wanted.some((value) => (value === NONE ? values.length === 0 : values.includes(value)));
    case "exact":
      return wanted[0] === NONE ? values.length === 0 : values.includes(wanted[0] ?? "");
    case "range": {
      const [from, to] = wanted;
      return values.some((value) => (!from || value >= from) && (!to || value <= to));
    }
    // An operator this version does not know: do not hide anything because of it.
    default:
      return true;
  }
};

const passes = (item: TWorkItem, expression: unknown): boolean => {
  if (!expression || typeof expression !== "object") return true;
  const node = expression as TCondition;
  if (Array.isArray(node.and)) return node.and.every((child) => passes(item, child));
  return Object.entries(node).every(([key, value]) => matches(item, key, value));
};

const parseFilters = (raw: string | undefined): unknown => {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
};

// Ordering

const compareBy = (orderBy: string | undefined) => {
  const descending = orderBy?.startsWith("-") ?? false;
  const key = (orderBy ?? "sort_order").replace(/^-/, "");
  const valueOf = (item: TWorkItem): string | number => {
    switch (key) {
      case "priority":
        // "-priority" in the UI means most urgent first.
        return -(PRIORITY_RANK[item.priority] ?? 4);
      case "created_at":
      case "updated_at":
      case "start_date":
      case "target_date":
        return item[key] ?? "";
      case "sequence_id":
        return item.sequence_id;
      default:
        return item.sort_order;
    }
  };
  return (a: TWorkItem, b: TWorkItem) => {
    const x = valueOf(a);
    const y = valueOf(b);
    const order = x < y ? -1 : x > y ? 1 : 0;
    return (descending ? -order : order) || a.sequence_id - b.sequence_id;
  };
};

// Response

const bucket = (items: TWorkItem[], groupBy: string | undefined) => {
  const groups: Record<string, TWorkItem[]> = {};
  for (const item of items) {
    for (const group of groupsOf(item, groupBy ?? "")) (groups[group] ??= []).push(item);
  }
  return groups;
};

/** Filters, sorts, groups and pages work items the way a list asked for them. */
export const queryWorkItems = (all: TWorkItem[], params: TParams) => {
  const filters = parseFilters(params.filters);
  const withSubItems = params.sub_issue !== "false";
  // A cycle's or module's page asks for the project list with cycle=<id> or module=<id>.
  const inScope = (item: TWorkItem) =>
    (!params.cycle || item.cycle_id === params.cycle) && (!params.module || item.module_ids.includes(params.module));
  const matching = all.filter((item) => inScope(item) && passes(item, filters));
  // A sub-item is left out only under a parent that is in the list, where it can be opened. Hidden
  // without one, finished sub-items were missing from "Completed" and a cycle of them looked empty.
  const shown = new Set(matching.map((item) => item.id));
  const items = withSubItems ? matching : matching.filter((item) => !item.parent_id || !shown.has(item.parent_id));
  items.sort(compareBy(params.order_by));

  const groupBy = params.group_by && GROUPABLE.has(params.group_by) ? params.group_by : undefined;
  const subGroupBy =
    groupBy && params.sub_group_by && GROUPABLE.has(params.sub_group_by) ? params.sub_group_by : undefined;

  let results: unknown = items;
  if (groupBy) {
    const grouped: Record<string, { results: unknown; total_results: number }> = {};
    for (const [group, groupItems] of Object.entries(bucket(items, groupBy))) {
      if (!subGroupBy) {
        grouped[group] = { results: groupItems, total_results: groupItems.length };
        continue;
      }
      const sub: Record<string, { results: TWorkItem[]; total_results: number }> = {};
      for (const [subGroup, subItems] of Object.entries(bucket(groupItems, subGroupBy))) {
        sub[subGroup] = { results: subItems, total_results: subItems.length };
      }
      grouped[group] = { results: sub, total_results: groupItems.length };
    }
    results = grouped;
  }

  const perPage = Number(params.per_page) || items.length || 1;
  return {
    grouped_by: groupBy ?? null,
    sub_grouped_by: subGroupBy ?? null,
    next_cursor: `${perPage}:1:0`,
    prev_cursor: `${perPage}:-1:1`,
    next_page_results: false,
    prev_page_results: false,
    total_count: items.length,
    count: items.length,
    total_pages: 1,
    extra_stats: null,
    total_results: items.length,
    results,
  };
};
