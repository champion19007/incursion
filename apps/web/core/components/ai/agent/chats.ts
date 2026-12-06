// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
// oxlint-disable oxc/no-map-spread -- React state is copied, never changed in place

// Saved Agent chats: what one conversation holds, and the plain helpers around it. Chats are kept
// in this browser (localStorage), one list per workspace.

import type { TAiAgentExecutionResult, TAiAgentResponse, TAiChatMessage } from "@/edge/session";

/** Chat scope that lets the agent pick or create the project itself. Any other scope is a project id. */
export const ANY_PROJECT = "auto";
export const DEFAULT_TOKEN_LIMIT = 8000;
/** Past this share of the limit, the page offers to summarize older messages. */
export const LONG_CHAT_RATIO = 0.75;
const MAX_SAVED_CHATS = 30;

export type TAgentTurn = {
  id: string;
  prompt: string;
  response?: TAiAgentResponse;
  execution?: TAiAgentExecutionResult;
  error?: string;
  loading?: boolean;
  /** For a clarify turn: the answer that was sent, which locks the card. */
  clarifySubmittedAnswer?: string;
};

export type TSavedChat = {
  id: string;
  title: string;
  projectScopeId: string;
  updatedAt: number;
  /** Older messages, summarized by the agent to keep the chat within its context. */
  compactedSummary?: string;
  tokensUsed?: number;
  tokenLimit?: number;
  turns: TAgentTurn[];
};

export const newChat = (projectScopeId = ANY_PROJECT): TSavedChat => ({
  id: crypto.randomUUID(),
  title: "New chat",
  projectScopeId,
  updatedAt: Date.now(),
  turns: [],
});

/** One turn as the short messages the agent reads back as history. */
const turnMessages = (turn: TAgentTurn): TAiChatMessage[] => {
  const messages: TAiChatMessage[] = [{ role: "user", content: turn.prompt }];
  const res = turn.response;
  if (!res || !("mode" in res)) return messages;
  if (res.mode === "plan") {
    const items = res.plan.items.map((item) => `${item.ref}:${item.name}`).join(", ");
    const risks = res.plan.risks.map((risk) => risk.title).join(", ");
    const parts = [res.summary];
    if (items) parts.push(`Items: ${items}.`);
    if (risks) parts.push(`Risks: ${risks}.`);
    if (turn.execution) parts.push(`Applied to project ${turn.execution.project.name}.`);
    messages.push({ role: "assistant", content: parts.join(" ") });
  } else if (res.mode === "clarify") {
    const questions = res.questions.map((q) => q.question).join(" | ");
    messages.push({ role: "assistant", content: `${res.summary}: ${questions}` });
  } else if (res.mode === "guide" || res.mode === "refusal") {
    messages.push({ role: "assistant", content: res.reply.slice(0, 600) });
  }
  return messages;
};

export const chatHistory = (turns: TAgentTurn[]): TAiChatMessage[] =>
  turns.filter((turn) => !turn.loading && !turn.error).flatMap(turnMessages);

/** A rough token count (about 4 characters each) for when the server has not reported one. */
export const estimateTokens = (turns: TAgentTurn[], summary = "") => {
  const historyChars = chatHistory(turns).reduce((sum, message) => sum + message.content.length + 16, 0);
  return Math.ceil((historyChars + summary.length) / 4);
};

/** The context use the server reported with a response, if any. */
export const reportedUsage = (res: TAiAgentResponse) => {
  if ("contextUsage" in res && res.contextUsage) return res.contextUsage;
  if ("tokensUsed" in res) return { tokensUsed: res.tokensUsed, tokenLimit: res.tokenLimit };
  return undefined;
};

/** What to tell the person when an agent request fails. */
export const agentErrorMessage = (error: unknown): string => {
  const { error: code, detail } = (error ?? {}) as { error?: unknown; detail?: unknown };
  if (typeof detail === "string" && detail.trim()) return detail;
  if (code === "ai_unavailable") return "The AI isn't available on this server. You can still try a sample plan.";
  if (code === "ai_rate_limited") return "Today's AI limit is reached. Try again tomorrow.";
  return "That didn't work. Try again in a moment.";
};

/** "now", "5m", "3h", "2d". */
export const formatAge = (timestamp: number) => {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
};

const storageKey = (slug: string) => `qwertyqas-agent-chats-v2:${slug}`;
/** Chats saved before chats had a project scope; they load as "any project" chats. */
const oldStorageKey = (slug: string) => `qwertyqas-agent-chats:${slug}`;

const readList = (key: string): TSavedChat[] => {
  const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
  return Array.isArray(value) ? (value as TSavedChat[]) : [];
};

/** This workspace's saved chats, newest first; one empty chat when there are none. */
export const loadChats = (slug: string): TSavedChat[] => {
  try {
    const saved = readList(storageKey(slug));
    if (saved.length > 0) return saved;
    const old = readList(oldStorageKey(slug));
    if (old.length > 0) return old.map((chat) => ({ ...chat, projectScopeId: ANY_PROJECT }));
  } catch {
    // Unreadable history: start fresh.
  }
  return [newChat()];
};

export const saveChats = (slug: string, chats: TSavedChat[]) => {
  const toSave = chats.slice(0, MAX_SAVED_CHATS).map((chat) => ({
    ...chat,
    turns: chat.turns.map((turn) => ({ ...turn, loading: undefined })),
  }));
  try {
    localStorage.setItem(storageKey(slug), JSON.stringify(toSave));
  } catch {
    // Browser storage is full: the chats stay in memory for this visit.
  }
};
