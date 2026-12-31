/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Importing from other tools' export files (Agile settings > Import): a Trello board's JSON, or
// a CSV export from Jira, Asana or Pivotal Tracker; and a GitHub repository's issues through a
// personal token the person pastes (used once in the browser, never stored). Each becomes a
// Incursion planning pack (agile-pack-routes.ts), so it is checked, previewed and imported the
// same way as a Taiga export.

type TJson = Record<string, unknown>;
type TGroup = "backlog" | "unstarted" | "started" | "completed" | "cancelled";

const FORMAT = "qwertyqas-planning-v1";
const MAX_ITEMS = 5000;

const text = (value: unknown) =>
  typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): TJson =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as TJson) : {};
const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
const html = (value: unknown) => {
  const body = text(value).trim();
  return body ? `<p>${escapeHtml(body).replaceAll("\n", "<br>")}</p>` : "<p></p>";
};
/** A date as YYYY-MM-DD, or null when it does not read as one. */
const day = (value: unknown) => {
  const raw = text(value).trim();
  if (!raw) return null;
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(raw)?.[0];
  if (iso) return iso;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : null;
};
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** A workflow column's group from its name, as most tools name them. */
export const groupOf = (name: string): TGroup => {
  const lower = name.toLowerCase();
  if (/(won'?t|cancel|reject|duplicate|invalid)/.test(lower)) return "cancelled";
  if (/(done|complete|closed|resolved|accepted|shipped|released|finished)/.test(lower)) return "completed";
  if (/(progress|doing|started|review|testing|qa|delivered|active|working)/.test(lower)) return "started";
  if (/(backlog|icebox|unscheduled|someday|ideas?)$/.test(lower)) return "backlog";
  return "unstarted";
};

const PRIORITY_WORDS: [RegExp, string][] = [
  [/(highest|blocker|urgent|critical|p0)/i, "urgent"],
  [/(high|major|p1)/i, "high"],
  [/(medium|normal|p2)/i, "medium"],
  [/(low|minor|trivial|p3|p4)/i, "low"],
];
const priorityOf = (value: unknown) => PRIORITY_WORDS.find(([pattern]) => pattern.test(text(value)))?.[1] ?? "none";

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export const parseCsv = (input: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = input.replace(/^﻿/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
};

/** CSV rows as records by header; a header that repeats (Jira's Labels, Sprint) collects every value. */
const csvRecords = (rows: string[][]) => {
  const [header = [], ...body] = rows;
  return body.map((values) => {
    const out: Record<string, string[]> = {};
    header.forEach((name, index) => {
      const value = (values[index] ?? "").trim();
      (out[name.trim()] ??= []).push(value);
    });
    return out;
  });
};
const first = (row: Record<string, string[]>, ...names: string[]) => {
  for (const name of names) {
    const value = row[name]?.find((entry) => entry !== "");
    if (value) return value;
  }
  return "";
};
const all = (row: Record<string, string[]>, name: string) => (row[name] ?? []).filter(Boolean);

type TItem = {
  key: string;
  name: string;
  kind: "story" | "task" | "issue" | "epic";
  description_html: string;
  state_key: string | null;
  parent_key?: string | null;
  epic_keys?: string[];
  cycle_key?: string | null;
  priority?: string;
  target_date?: string | null;
  tags?: string[];
  assignees?: string[];
  comments?: { html: string; author: string }[];
};

/** States named in order of first use, each once, with a group from its name. */
const statesFrom = (names: string[], groups: Map<string, TGroup> = new Map()) => {
  const seen = new Map<string, { key: string; name: string; group: TGroup; color: string }>();
  for (const name of names) {
    const label = name.trim() || "To do";
    if (!seen.has(label)) {
      seen.set(label, {
        key: `state:${label}`,
        name: label.slice(0, 80),
        group: groups.get(label) ?? groupOf(label),
        color: "#8892a4",
      });
    }
  }
  return [...seen.values()];
};

const pack = (
  source: string,
  states: { key: string; name: string; group: TGroup; color: string }[],
  items: TItem[],
  cycles: { key: string; name: string; start_date: string | null; end_date: string | null }[],
  warnings: string[]
) => {
  if (items.length > MAX_ITEMS) throw new Error(`At most ${MAX_ITEMS} work items can be imported at once.`);
  const byKey = new Map(items.map((item) => [item.key, item]));
  // Only tasks have a parent here. A story or bug under an epic is linked to the epic instead.
  let unlinked = 0;
  for (const item of items) {
    if (item.kind === "task" || !item.parent_key) continue;
    if (item.kind !== "epic" && byKey.get(item.parent_key)?.kind === "epic") item.epic_keys = [item.parent_key];
    else unlinked += 1;
    item.parent_key = null;
  }
  if (unlinked > 0)
    warnings.push(
      `${unlinked} work items lose the link to their parent: only sub-tasks and work under an epic keep it.`
    );
  // Tasks may hang only off an item that is in the file and itself top level.
  for (const item of items) {
    const parent = item.parent_key ? byKey.get(item.parent_key) : undefined;
    if (item.parent_key && (!parent || parent.parent_key)) {
      item.parent_key = null;
      if (item.kind === "task") item.kind = "story";
    }
    if (item.kind === "task" && !item.parent_key) item.kind = "story";
  }
  return { format: FORMAT, source, states, cycles, items, warnings: [...new Set(warnings)] };
};

// Trello (board JSON export)

export const isTrello = (raw: TJson) => Array.isArray(raw.cards) && Array.isArray(raw.lists);

/** A Trello board export as the import format. Closed lists are left out. */
export const trelloPack = (raw: TJson) => {
  const lists = list(raw.lists)
    .map(record)
    .filter((entry) => entry.closed !== true);
  const listName = new Map(lists.map((entry) => [text(entry.id), text(entry.name)]));
  const comments = new Map<string, { html: string; author: string }[]>();
  for (const action of list(raw.actions).map(record)) {
    if (action.type !== "commentCard") continue;
    const data = record(action.data);
    const cardId = text(record(data.card).id);
    (comments.get(cardId) ?? comments.set(cardId, []).get(cardId)!).push({
      html: html(data.text),
      author: text(record(action.memberCreator).fullName) || "Trello member",
    });
  }
  const cards = list(raw.cards)
    .map(record)
    .filter((card) => card.closed !== true && listName.has(text(card.idList)));
  const states = statesFrom(lists.map((entry) => text(entry.name)));
  const items: TItem[] = cards.map((card) => ({
    key: `trello:${text(card.id)}`,
    name: text(card.name).slice(0, 255) || "Untitled card",
    kind: "story",
    description_html: html(card.desc),
    state_key: `state:${(listName.get(text(card.idList)) ?? "").trim() || "To do"}`,
    target_date: day(card.due),
    tags: list(card.labels)
      .map((label) => text(record(label).name))
      .filter(Boolean),
    // Used once, so reversing in place is fine (no toReversed in web code).
    // oxlint-disable-next-line unicorn/no-array-reverse
    comments: (comments.get(text(card.id)) ?? []).reverse(),
  }));
  return pack(
    `trello:${text(raw.name) || "board"}`,
    states,
    items,
    [],
    [
      "Trello members are not matched to people here; cards come in unassigned. Attachments and checklists are left out.",
    ]
  );
};

// Jira (CSV export)

const jiraKind = (type: string): TItem["kind"] => {
  const lower = type.toLowerCase();
  if (lower === "epic") return "epic";
  if (lower.includes("sub")) return "task";
  if (lower === "bug") return "issue";
  return "story";
};

/** A Jira CSV export as the import format. */
export const jiraPack = (rows: Record<string, string[]>[]) => {
  const idToKey = new Map(rows.map((row) => [first(row, "Issue id"), first(row, "Issue key")]));
  const sprints = new Map<string, { key: string; name: string; start_date: null; end_date: null }>();
  const items: TItem[] = rows.map((row) => {
    const key = first(row, "Issue key", "Issue id");
    const sprint = all(row, "Sprint").at(-1);
    if (sprint) sprints.set(sprint, { key: `sprint:${sprint}`, name: sprint, start_date: null, end_date: null });
    const parent = first(row, "Parent id", "Parent key", "Parent", "Custom field (Epic Link)");
    const assignee = first(row, "Assignee");
    return {
      key: `jira:${key}`,
      name: first(row, "Summary").slice(0, 255) || key,
      kind: jiraKind(first(row, "Issue Type")),
      description_html: html(first(row, "Description")),
      state_key: `state:${first(row, "Status") || "To do"}`,
      parent_key: parent ? `jira:${idToKey.get(parent) ?? parent}` : null,
      cycle_key: sprint ? `sprint:${sprint}` : null,
      priority: priorityOf(first(row, "Priority")),
      target_date: day(first(row, "Due date", "Due Date")),
      tags: all(row, "Labels"),
      assignees: isEmail(assignee) ? [assignee] : [],
    };
  });
  return pack(
    "jira",
    statesFrom(rows.map((row) => first(row, "Status"))),
    items,
    [...sprints.values()],
    [
      "Jira people are matched by email address only; others come in unassigned. Attachments, links and history are left out.",
    ]
  );
};

// Asana (CSV export)

export const asanaPack = (rows: Record<string, string[]>[]) => {
  const groups = new Map<string, TGroup>([["Done", "completed"]]);
  const stateOf = (row: Record<string, string[]>) =>
    first(row, "Completed At") ? "Done" : first(row, "Section/Column") || "To do";
  const byName = new Map(rows.map((row) => [first(row, "Name"), first(row, "Task ID")]));
  const items: TItem[] = rows.map((row) => {
    const parent = first(row, "Parent task");
    const email = first(row, "Assignee Email");
    return {
      key: `asana:${first(row, "Task ID") || first(row, "Name")}`,
      name: first(row, "Name").slice(0, 255) || "Untitled task",
      kind: parent ? "task" : "story",
      description_html: html(first(row, "Notes")),
      state_key: `state:${stateOf(row)}`,
      parent_key: parent ? `asana:${byName.get(parent) ?? parent}` : null,
      target_date: day(first(row, "Due Date")),
      tags: first(row, "Tags")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      assignees: isEmail(email) ? [email] : [],
    };
  });
  return pack(
    "asana",
    statesFrom(rows.map(stateOf), groups),
    items,
    [],
    ["Asana people are matched by email address only. Attachments, comments and custom fields are left out."]
  );
};

// Pivotal Tracker (CSV export)

const PIVOTAL_GROUPS: Record<string, TGroup> = {
  unscheduled: "backlog",
  unstarted: "unstarted",
  planned: "unstarted",
  started: "started",
  finished: "started",
  delivered: "started",
  rejected: "started",
  accepted: "completed",
};

/** A Pivotal Tracker CSV export as the import format. */
export const pivotalPack = (rows: Record<string, string[]>[]) => {
  const cycles = new Map<string, { key: string; name: string; start_date: string | null; end_date: string | null }>();
  const stateName = (row: Record<string, string[]>) => first(row, "Current State") || "unstarted";
  const groups = new Map(
    rows.map((row) => [stateName(row), PIVOTAL_GROUPS[stateName(row).toLowerCase()] ?? groupOf(stateName(row))])
  );
  const items: TItem[] = rows.map((row) => {
    const iteration = first(row, "Iteration");
    if (iteration) {
      cycles.set(iteration, {
        key: `iteration:${iteration}`,
        name: `Iteration ${iteration}`,
        start_date: day(first(row, "Iteration Start")),
        end_date: day(first(row, "Iteration End")),
      });
    }
    return {
      key: `pivotal:${first(row, "Id") || first(row, "Title")}`,
      name: first(row, "Title").slice(0, 255) || "Untitled story",
      kind: first(row, "Type").toLowerCase() === "bug" ? "issue" : "story",
      description_html: html(first(row, "Description")),
      state_key: `state:${stateName(row)}`,
      cycle_key: iteration ? `iteration:${iteration}` : null,
      target_date: day(first(row, "Deadline")),
      tags: first(row, "Labels")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    };
  });
  return pack(
    "pivotal",
    statesFrom(rows.map(stateName), groups),
    items,
    [...cycles.values()],
    ["Pivotal people are not matched; stories come in unassigned. Estimates, tasks and comments are left out."]
  );
};

// Choosing by file

/** A CSV export's planning pack, by its header; undefined when it is no export we know. */
export const csvPack = (input: string) => {
  const rows = parseCsv(input);
  const header = new Set((rows[0] ?? []).map((name) => name.trim()));
  const records = csvRecords(rows);
  if (header.has("Issue key") && header.has("Summary")) return jiraPack(records);
  if (header.has("Task ID") && header.has("Name")) return asanaPack(records);
  if (header.has("Current State") && header.has("Title")) return pivotalPack(records);
  return undefined;
};

// GitHub (issues, by token)

/** A repository's issues as a planning pack; pull requests are left out. */
export const githubPack = (repository: string, issues: TJson[]) => {
  const items: TItem[] = issues
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({
      key: `github:${text(issue.number)}`,
      name: text(issue.title).slice(0, 255) || `#${text(issue.number)}`,
      kind: list(issue.labels).some((label) => /bug/i.test(text(record(label).name))) ? "issue" : "story",
      description_html: html(issue.body),
      state_key: issue.state === "closed" ? "state:Done" : "state:Open",
      tags: list(issue.labels)
        .map((label) => text(record(label).name))
        .filter(Boolean),
    }));
  return pack(
    `github:${repository}`,
    statesFrom(["Open", "Done"], new Map([["Done", "completed"]])),
    items,
    [],
    ["GitHub people are not matched; issues come in unassigned. Comments are left out."]
  );
};

/** Reads up to 1,000 issues of owner/name with the person's token (it never leaves this browser except to GitHub). */
export const fetchGithubIssues = async (repository: string, token: string, fetcher: typeof fetch = fetch) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Enter the repository as owner/name.");
  const issues: TJson[] = [];
  for (let page = 1; page <= 10; page += 1) {
    // oxlint-disable-next-line no-await-in-loop -- pages come one after another
    const response = await fetcher(
      `https://api.github.com/repos/${repository}/issues?state=all&per_page=100&page=${page}`,
      { headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` } }
    );
    if (response.status === 401 || response.status === 403) throw new Error("GitHub refused the token.");
    if (response.status === 404) throw new Error("GitHub has no such repository for this token.");
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
    // oxlint-disable-next-line no-await-in-loop -- pages come one after another
    const batch = list(await response.json()).map(record);
    issues.push(...batch);
    if (batch.length < 100) break;
  }
  return issues;
};
