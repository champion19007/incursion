// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Prompt builders and strict validators for structured AI workflows:
// - "Describe it, get a work item"
// - Auto-triage Intake (labels, priority, duplicate check)
// - Ask instead of filtering (NL -> Plane rich_filters expression)
// - Split work item / epic into sub-items
// - Weekly project recap and cycle wrap-up summaries

import { APP_ONLY_AI_RULES, aiTextToSafeHtml } from "./ai";
import type {
  TAiCycleWrapUpContext,
  TAiIntakeContext,
  TAiProjectContext,
  TAiRecapContext,
  TAiSplitContext,
} from "./workspace/ai-context";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
type TPriority = (typeof PRIORITIES)[number];

const STATE_GROUPS = ["backlog", "unstarted", "started", "completed", "cancelled"] as const;

const stripHtml = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const isValidCalendarDate = (raw: unknown): raw is string => {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
};

const normPriority = (value: unknown, fallback: TPriority = "none"): TPriority => {
  if (typeof value !== "string") return fallback;
  const low = value.trim().toLowerCase();
  return (PRIORITIES as readonly string[]).includes(low) ? (low as TPriority) : fallback;
};

const matchByIdOrName = <T extends { id: string }>(
  raw: unknown,
  list: T[],
  namesOf: (item: T) => string[]
): string | null => {
  if (typeof raw !== "string") return null;
  const token = raw.trim();
  if (!token) return null;
  const exactId = list.find((item) => item.id === token);
  if (exactId) return exactId.id;
  const lower = token.toLowerCase().replace(/^[@#]/, "");
  const exactName = list.find((item) => namesOf(item).some((n) => n.toLowerCase() === lower));
  if (exactName) return exactName.id;
  // Fall back to unique substring match only on unambiguous multi-char tokens (e.g. first name "Sunny").
  if (lower.length >= 2) {
    const partial = list.filter((item) => namesOf(item).some((n) => n.toLowerCase().includes(lower)));
    if (partial.length === 1) return partial[0]!.id;
  }
  return null;
};

const resolveIdList = <T extends { id: string }>(
  raw: unknown,
  list: T[],
  namesOf: (item: T) => string[],
  max = 10
): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const matched = matchByIdOrName(entry, list, namesOf);
    if (matched) seen.add(matched);
    if (seen.size >= max) break;
  }
  return [...seen];
};

// ---------------------------------------------------------------- "Describe it, get a work item"

export type TDraftWorkItem = {
  name: string;
  description_html: string;
  priority: TPriority;
  assignee_ids: string[];
  label_ids: string[];
  state_id: string | null;
  cycle_id: string | null;
  target_date: string | null;
};

export const buildDraftWorkItemPrompt = (ctx: TAiProjectContext, description: string) => {
  const membersList = ctx.members.map((m) => `${m.id} (${m.displayName})`).join(", ") || "none";
  const labelsList = ctx.labels.map((l) => `${l.id} (${l.name})`).join(", ") || "none";
  const statesList =
    ctx.states
      .filter((s) => !s.is_triage)
      .map((s) => `${s.id} (${s.name})`)
      .join(", ") || "none";
  const cyclesList =
    ctx.cycles.map((c) => `${c.id} (${c.name} ${c.start_date ?? ""}..${c.end_date ?? ""})`).join(", ") || "none";

  return {
    system:
      `${APP_ONLY_AI_RULES}\n\n` +
      "You turn a short natural-language description into a structured project management work item. " +
      "Return ONLY valid JSON with keys: name, description, priority, assignee_ids, label_ids, state_id, cycle_id, target_date. " +
      "Rules: name must be a concise title (max 150 chars); description is brief Markdown; " +
      "priority must be one of urgent, high, medium, low, none; " +
      "target_date must be YYYY-MM-DD or null; only use IDs from the provided project lists, never invent IDs.",
    prompt:
      `Today (UTC): ${ctx.today}\n` +
      `Project: ${ctx.project.name} (${ctx.project.identifier})\n` +
      `Members: ${membersList}\n` +
      `Labels: ${labelsList}\n` +
      `States: ${statesList}\n` +
      `Cycles: ${cyclesList}\n\n` +
      `User description: ${description}`,
    maxTokens: 500,
  };
};

export const validateDraftWorkItem = (ctx: TAiProjectContext, raw: unknown): TDraftWorkItem | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 255) : "";
  if (!name) return null;

  const descRaw = typeof obj.description === "string" ? obj.description.trim().slice(0, 8000) : "";
  const description_html = descRaw ? aiTextToSafeHtml(descRaw) : "";
  const priority = normPriority(obj.priority, "none");

  const assignee_ids = resolveIdList(
    obj.assignee_ids,
    ctx.members,
    (m) => [m.displayName, m.email.split("@")[0] ?? ""],
    20
  );
  const label_ids = resolveIdList(obj.label_ids, ctx.labels, (l) => [l.name], 50);

  const nonTriageStates = ctx.states.filter((s) => !s.is_triage);
  const state_id = matchByIdOrName(obj.state_id, nonTriageStates, (s) => [s.name]);
  const cycle_id = matchByIdOrName(obj.cycle_id, ctx.cycles, (c) => [c.name]);
  const target_date = isValidCalendarDate(obj.target_date) ? obj.target_date : null;

  return { name, description_html, priority, assignee_ids, label_ids, state_id, cycle_id, target_date };
};

// ---------------------------------------------------------------- Auto-triage Intake

export type TAutoTriageSuggestion = {
  priority: TPriority;
  label_ids: string[];
  duplicate_of_id: string | null;
  reason: string;
};

export const buildAutoTriagePrompt = (ctx: TAiIntakeContext) => {
  const labelsList = ctx.labels.map((l) => `${l.id} (${l.name})`).join(", ") || "none";
  const existing =
    ctx.candidates.map((c) => `${c.id} | ${ctx.project.identifier}-${c.sequence_id}: ${c.name}`).join("\n") || "none";
  const body = stripHtml(ctx.item.description_html).slice(0, 1500);

  return {
    system:
      `${APP_ONLY_AI_RULES}\n\n` +
      "You triage an incoming project intake request. Return ONLY valid JSON with keys: " +
      "priority, label_ids, duplicate_of_id, reason. " +
      "priority must be one of urgent, high, medium, low, none. " +
      "label_ids must be an array of IDs from the project's label list. " +
      "duplicate_of_id must be the exact ID of an existing item ONLY if it is clearly reporting the same issue, otherwise null. " +
      "reason must be a single short sentence explaining the triage.",
    prompt:
      `Project: ${ctx.project.name} (${ctx.project.identifier})\n` +
      `Labels: ${labelsList}\n\n` +
      `New Intake Item (${ctx.project.identifier}-${ctx.item.sequence_id}):\n` +
      `Title: ${ctx.item.name}\n` +
      `Description: ${body || "(empty)"}\n\n` +
      `Existing Work Items:\n${existing}`,
    maxTokens: 350,
  };
};

export const validateAutoTriage = (ctx: TAiIntakeContext, raw: unknown): TAutoTriageSuggestion | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const priority = normPriority(obj.priority, "none");
  const label_ids = resolveIdList(obj.label_ids, ctx.labels, (l) => [l.name], 10);

  let duplicate_of_id: string | null = null;
  if (typeof obj.duplicate_of_id === "string" && obj.duplicate_of_id.trim()) {
    const token = obj.duplicate_of_id.trim();
    const matched = ctx.candidates.find(
      (c) =>
        c.id === token ||
        token.toUpperCase() === `${ctx.project.identifier}-${c.sequence_id}`.toUpperCase() ||
        token === `#${c.sequence_id}`
    );
    if (matched && matched.id !== ctx.item.id) duplicate_of_id = matched.id;
  }

  const reason = typeof obj.reason === "string" ? obj.reason.trim().slice(0, 300) : "";
  return { priority, label_ids, duplicate_of_id, reason };
};

// ---------------------------------------------------------------- Ask instead of filtering

export type TParsedNlFilter = {
  rich_filters: Record<string, unknown>;
  summary: string;
};

const addDaysUtc = (isoDay: string, deltaDays: number) => {
  const ms = Date.parse(`${isoDay}T00:00:00Z`) + deltaDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
};

export const buildParseFilterPrompt = (ctx: TAiProjectContext, currentUserId: string, query: string) => {
  const me = ctx.members.find((m) => m.id === currentUserId);
  const membersList =
    ctx.members
      .map((m) => `${m.id} (${m.displayName}${m.id === currentUserId ? ", current user / me" : ""})`)
      .join(", ") || "none";
  const statesList =
    ctx.states
      .filter((s) => !s.is_triage)
      .map((s) => `${s.id} (${s.name}, group=${s.state_group})`)
      .join(", ") || "none";
  const labelsList = ctx.labels.map((l) => `${l.id} (${l.name})`).join(", ") || "none";
  const cyclesList = ctx.cycles.map((c) => `${c.id} (${c.name})`).join(", ") || "none";
  const modulesList = ctx.modules.map((m) => `${m.id} (${m.name})`).join(", ") || "none";

  return {
    system:
      `${APP_ONLY_AI_RULES}\n\n` +
      "You translate a natural-language work item filter request into structured filter fields. " +
      "Return ONLY valid JSON with keys: state_ids (string[]), state_groups (string[]), priorities (string[]), " +
      "assignee_ids (string[], use 'None' for unassigned), label_ids (string[]), cycle_ids (string[]), module_ids (string[]), " +
      "due_preset ('overdue' | 'today' | 'week' | 'month' | 'none' | null), due_from (YYYY-MM-DD|null), due_to (YYYY-MM-DD|null), summary (string). " +
      "Only include IDs from the lists provided. For 'overdue' or 'open' questions, include state_groups=['backlog','unstarted','started'] unless completed items are requested.",
    prompt:
      `Today (UTC): ${ctx.today}\n` +
      `Current user: ${me ? `${me.id} (${me.displayName})` : currentUserId}\n` +
      `Members: ${membersList}\n` +
      `States: ${statesList}\n` +
      `Labels: ${labelsList}\n` +
      `Cycles: ${cyclesList}\n` +
      `Modules: ${modulesList}\n\n` +
      `Filter query: ${query}`,
    maxTokens: 400,
  };
};

export const validateParsedNlFilter = (
  ctx: TAiProjectContext,
  currentUserId: string,
  raw: unknown
): TParsedNlFilter | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const conditions: Record<string, string>[] = [];

  const nonTriageStates = ctx.states.filter((s) => !s.is_triage);
  const stateIds = resolveIdList(obj.state_ids, nonTriageStates, (s) => [s.name], 20);
  if (stateIds.length > 0) conditions.push({ state_id__in: stateIds.join(",") });

  if (Array.isArray(obj.state_groups)) {
    const groups = [
      ...new Set(
        obj.state_groups
          .map((g) => String(g).trim().toLowerCase())
          .filter((g) => (STATE_GROUPS as readonly string[]).includes(g))
      ),
    ];
    if (groups.length > 0) conditions.push({ state_group__in: groups.join(",") });
  }

  if (Array.isArray(obj.priorities)) {
    const priorities = [
      ...new Set(
        obj.priorities
          .map((p) => String(p).trim().toLowerCase())
          .filter((p) => (PRIORITIES as readonly string[]).includes(p))
      ),
    ];
    if (priorities.length > 0) conditions.push({ priority__in: priorities.join(",") });
  }

  if (Array.isArray(obj.assignee_ids)) {
    const assignees: string[] = [];
    for (const entry of obj.assignee_ids) {
      const s = typeof entry === "string" ? entry.trim().toLowerCase() : "";
      if (s === "none" || s === "unassigned") {
        assignees.push("None");
      } else if (s === "me" || s === "myself") {
        assignees.push(currentUserId);
      } else {
        const matched = matchByIdOrName(entry, ctx.members, (m) => [m.displayName, m.email.split("@")[0] ?? ""]);
        if (matched) assignees.push(matched);
      }
    }
    const uniqueAssignees = [...new Set(assignees)].slice(0, 20);
    if (uniqueAssignees.length > 0) conditions.push({ assignee_id__in: uniqueAssignees.join(",") });
  }

  const labelIds = resolveIdList(obj.label_ids, ctx.labels, (l) => [l.name], 20);
  if (labelIds.length > 0) conditions.push({ label_id__in: labelIds.join(",") });

  const cycleIds = resolveIdList(obj.cycle_ids, ctx.cycles, (c) => [c.name], 10);
  if (cycleIds.length > 0) conditions.push({ cycle_id__in: cycleIds.join(",") });

  const moduleIds = resolveIdList(obj.module_ids, ctx.modules, (m) => [m.name], 10);
  if (moduleIds.length > 0) conditions.push({ module_id__in: moduleIds.join(",") });

  const preset = typeof obj.due_preset === "string" ? obj.due_preset.trim().toLowerCase() : "";
  if (preset === "overdue") {
    conditions.push({ target_date__range: `1970-01-01,${addDaysUtc(ctx.today, -1)}` });
  } else if (preset === "today") {
    conditions.push({ target_date__range: `${ctx.today},${ctx.today}` });
  } else if (preset === "week") {
    conditions.push({ target_date__range: `${ctx.today},${addDaysUtc(ctx.today, 7)}` });
  } else if (preset === "month") {
    conditions.push({ target_date__range: `${ctx.today},${addDaysUtc(ctx.today, 30)}` });
  } else if (preset === "none") {
    conditions.push({ target_date__in: "None" });
  } else if (isValidCalendarDate(obj.due_from) || isValidCalendarDate(obj.due_to)) {
    const from = isValidCalendarDate(obj.due_from) ? obj.due_from : "1970-01-01";
    const to = isValidCalendarDate(obj.due_to) ? obj.due_to : "2099-12-31";
    if (from <= to) conditions.push({ target_date__range: `${from},${to}` });
  }

  if (conditions.length === 0) return null;
  const rich_filters = conditions.length === 1 ? conditions[0]! : { and: conditions };
  const summary =
    typeof obj.summary === "string" && obj.summary.trim() ? obj.summary.trim().slice(0, 200) : "AI filter";
  return { rich_filters, summary };
};

// ---------------------------------------------------------------- Break it down into tasks

export type TSplitSubTask = {
  name: string;
  description_html: string;
  priority: TPriority;
};

export const buildSplitWorkItemPrompt = (ctx: TAiSplitContext, instruction?: string) => {
  const existingText =
    ctx.existingChildren.length > 0
      ? `Existing sub-items (do not duplicate): ${ctx.existingChildren.join(", ")}\n`
      : "";
  const body = stripHtml(ctx.item.description_html).slice(0, 2500);
  return {
    system:
      `${APP_ONLY_AI_RULES}\n\n` +
      "You break an epic or parent work item down into concrete, actionable engineering/delivery sub-tasks. " +
      'Return ONLY valid JSON: { "tasks": [{ "name": string, "description": string, "priority": "urgent"|"high"|"medium"|"low"|"none" }] }. ' +
      "Produce 3 to 8 concrete sub-tasks ordered by execution sequence.",
    prompt:
      `Parent Item (${ctx.project.identifier}-${ctx.item.sequence_id}): ${ctx.item.name}\n` +
      `Priority: ${ctx.item.priority}\n` +
      `Description: ${body || "(none)"}\n` +
      existingText +
      (instruction ? `Extra instruction: ${instruction}\n` : ""),
    maxTokens: 900,
  };
};

export const validateSplitTasks = (raw: unknown): TSplitSubTask[] | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const tasksRaw = (raw as Record<string, unknown>).tasks;
  if (!Array.isArray(tasksRaw)) return null;
  const out: TSplitSubTask[] = [];
  for (const entry of tasksRaw.slice(0, 12)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 255) : "";
    if (!name) continue;
    const desc = typeof item.description === "string" ? item.description.trim().slice(0, 4000) : "";
    out.push({
      name,
      description_html: desc ? aiTextToSafeHtml(desc) : "",
      priority: normPriority(item.priority, "none"),
    });
  }
  return out.length > 0 ? out : null;
};

// ---------------------------------------------------------------- Summaries: weekly recap & cycle wrap-up

const formatSummaryItems = (list: { key: string; name: string }[]) =>
  list.length > 0 ? list.map((i) => `- ${i.key}: ${i.name}`).join("\n") : "- None";

export const buildWeeklyRecapPrompt = (ctx: TAiRecapContext) => ({
  system:
    `${APP_ONLY_AI_RULES}\n\n` +
    "You write a concise, executive weekly project recap in clean Markdown. " +
    "Cover: Highlights & Completed, Active Focus, Risks / Overdue Items. " +
    "Cite ONLY items and numbers given below. Keep it scannable with short bullet points.",
  prompt:
    `Project: ${ctx.project.name} (${ctx.project.identifier})\n` +
    `Period: ${ctx.periodStart} to ${ctx.periodEnd}\n` +
    `Counts: ${ctx.stats.completedThisWeek} completed, ${ctx.stats.createdThisWeek} created, ` +
    `${ctx.stats.inProgressCount} in progress, ${ctx.stats.overdueCount} overdue (${ctx.stats.openCount} total open)\n\n` +
    `Completed this week:\n${formatSummaryItems(ctx.completedItems)}\n\n` +
    `In progress:\n${formatSummaryItems(ctx.inProgressItems)}\n\n` +
    `Overdue:\n${ctx.overdueItems.map((i) => `- ${i.key}: ${i.name} (due ${i.target_date})`).join("\n") || "- None"}`,
  maxTokens: 700,
});

export const buildCycleWrapUpPrompt = (ctx: TAiCycleWrapUpContext) => ({
  system:
    `${APP_ONLY_AI_RULES}\n\n` +
    "You write a concise sprint/cycle wrap-up summary in clean Markdown. " +
    "Cover: Cycle Outcome & Velocity, Shipped Work, and Carried Over / Next Steps. " +
    "Cite ONLY the items and numbers provided.",
  prompt:
    `Project: ${ctx.project.name} (${ctx.project.identifier})\n` +
    `Cycle: ${ctx.cycle.name} (${ctx.cycle.start_date ?? "?"} to ${ctx.cycle.end_date ?? "?"})\n` +
    `Summary stats: ${ctx.stats.completedCount} completed out of ${ctx.stats.totalItems} ` +
    `(${ctx.stats.completionRate}% completion), ${ctx.stats.carryOverCount} incomplete, ${ctx.stats.cancelledCount} cancelled.\n\n` +
    `Completed items:\n${ctx.completedItems.map((i) => `- ${i.key}: ${i.name}`).join("\n") || "- None"}\n\n` +
    `Not finished / carry-over:\n${ctx.carryOverItems.map((i) => `- ${i.key}: ${i.name} [${i.stateName}]`).join("\n") || "- None"}`,
  maxTokens: 700,
});
