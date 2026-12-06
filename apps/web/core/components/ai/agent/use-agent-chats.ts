// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
// oxlint-disable oxc/no-map-spread -- React state is copied, never changed in place

// Everything the Agent page does with chats: load and save them, switch, send a message, apply a
// plan. The page's components only display what this returns.

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { mutate } from "swr";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TAiAgentPlan } from "@/edge/session";
import { useProject } from "@/hooks/store/use-project";
import { AIService } from "@/services/ai.service";
import {
  agentErrorMessage,
  ANY_PROJECT,
  chatHistory,
  DEFAULT_TOKEN_LIMIT,
  estimateTokens,
  loadChats,
  LONG_CHAT_RATIO,
  newChat,
  reportedUsage,
  saveChats,
  type TAgentTurn,
  type TSavedChat,
} from "./chats";
import { samplePlanResponse } from "./plans";

const aiService = new AIService();
const requestProject = (scope: string) => (scope === ANY_PROJECT ? undefined : scope);

export const useAgentChats = (slug: string) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const routeProjectId = searchParams.get("projectId")?.trim() || "";
  const { fetchProjects } = useProject();

  const [chats, setChats] = useState<TSavedChat[]>([]);
  const [activeChatId, setActiveChatId] = useState("");
  const [projectId, setProjectId] = useState(ANY_PROJECT);
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [applyingTurnId, setApplyingTurnId] = useState<string | null>(null);
  const handledRouteProject = useRef("");

  const activeChat = chats.find((chat) => chat.id === activeChatId) ?? chats[0];

  const updateChat = (chatId: string, change: (chat: TSavedChat) => TSavedChat) =>
    setChats((prev) => prev.map((chat) => (chat.id === chatId ? change(chat) : chat)));

  const updateTurn = (chatId: string, turnId: string, change: (turn: TAgentTurn) => TAgentTurn) =>
    updateChat(chatId, (chat) => ({
      ...chat,
      turns: chat.turns.map((turn) => (turn.id === turnId ? change(turn) : turn)),
    }));

  const showChat = (chat: TSavedChat) => {
    setActiveChatId(chat.id);
    setProjectId(chat.projectScopeId || ANY_PROJECT);
  };

  const addChat = (chat: TSavedChat) => {
    setChats((prev) => [chat, ...prev]);
    showChat(chat);
  };

  /** The page was opened for one project (?projectId=); picking another scope drops that. */
  const leaveProjectRoute = (scope: string) => {
    if (routeProjectId && scope !== routeProjectId) setSearchParams({});
  };

  // Load this workspace's chats.
  useEffect(() => {
    if (!slug) return;
    handledRouteProject.current = "";
    const loaded = loadChats(slug);
    setChats(loaded);
    showChat(loaded[0]!);
  }, [slug]);

  useEffect(() => {
    if (slug && chats.length > 0) saveChats(slug, chats);
  }, [slug, chats]);

  // A project's "Agent" link opens ?projectId=…: continue that project's chat, or start one.
  useEffect(() => {
    if (!routeProjectId || chats.length === 0 || handledRouteProject.current === routeProjectId) return;
    handledRouteProject.current = routeProjectId;
    const existing = chats.find((chat) => chat.projectScopeId === routeProjectId);
    if (existing) showChat(existing);
    else addChat(newChat(routeProjectId));
  }, [routeProjectId, chats]);

  const startChat = (scope = projectId) => {
    addChat(newChat(scope));
    leaveProjectRoute(scope);
    setDraft("");
  };

  const openChat = (chat: TSavedChat) => {
    showChat(chat);
    leaveProjectRoute(chat.projectScopeId || ANY_PROJECT);
  };

  const renameChat = (chatId: string, title: string) => {
    const trimmed = title.trim().slice(0, 60);
    if (trimmed) updateChat(chatId, (chat) => ({ ...chat, title: trimmed }));
  };

  const deleteChat = (chatId: string) => {
    const remaining = chats.filter((chat) => chat.id !== chatId);
    if (remaining.length === 0) {
      const fresh = newChat();
      setChats([fresh]);
      showChat(fresh);
      return;
    }
    setChats(remaining);
    if (activeChat?.id === chatId) showChat(remaining[0]!);
  };

  /** The project the next message is about. An empty chat takes it on as its own scope. */
  const chooseProject = (scope: string) => {
    setProjectId(scope);
    if (activeChat && activeChat.turns.length === 0)
      updateChat(activeChat.id, (chat) => ({ ...chat, projectScopeId: scope }));
    leaveProjectRoute(scope);
  };

  /** Replaces older messages with a summary, so a long chat still fits what the agent can read. */
  const summarize = async () => {
    const chat = activeChat;
    if (!chat || summarizing) return;
    const history = chatHistory(chat.turns);
    if (history.length < 3) {
      setToast({ type: TOAST_TYPE.INFO, title: "Not enough messages to summarize yet" });
      return;
    }
    setSummarizing(true);
    try {
      const res = await aiService.runAgent(slug, {
        compact: true,
        history,
        compactedSummary: chat.compactedSummary,
        projectId: requestProject(projectId),
      });
      if (!("compacted" in res) || !res.compacted) return;
      const { compactedSummary, keptHistory, summarizedCount } = res.compacted;
      const usage = reportedUsage(res);
      // keptHistory holds a user and an assistant message per kept turn.
      const keptTurns = Math.max(1, Math.floor(keptHistory.length / 2));
      updateChat(chat.id, (c) => ({
        ...c,
        compactedSummary,
        turns: c.turns.slice(-keptTurns),
        tokensUsed: usage?.tokensUsed ?? c.tokensUsed,
        tokenLimit: usage?.tokenLimit ?? c.tokenLimit,
        updatedAt: Date.now(),
      }));
      setToast({ type: TOAST_TYPE.SUCCESS, title: `Summarized ${summarizedCount} older messages` });
    } catch (error) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not summarize", message: agentErrorMessage(error) });
    } finally {
      setSummarizing(false);
    }
  };

  /**
   * Sends a message: the draft, or `text` (a suggestion, a clarify answer, a retry). An answer to a
   * clarify card names that turn, which then shows the answer and locks.
   */
  const send = async (text?: string, options: { answersTurnId?: string; autoCompact?: boolean } = {}) => {
    const command = (text ?? draft).trim();
    const chat = activeChat;
    if (!command || !slug || submitting || !chat) return;

    const turnId = crypto.randomUUID();
    const scope = projectId !== ANY_PROJECT ? projectId : chat.projectScopeId;
    updateChat(chat.id, (c) => ({
      ...c,
      title: c.turns.length === 0 ? command.slice(0, 44) : c.title,
      projectScopeId: scope,
      updatedAt: Date.now(),
      turns: [
        ...c.turns.map((turn) =>
          turn.id === options.answersTurnId ? { ...turn, clarifySubmittedAnswer: command } : turn
        ),
        { id: turnId, prompt: command, loading: true },
      ],
    }));
    if (text === undefined) setDraft("");
    setSubmitting(true);

    try {
      const response = await aiService.runAgent(slug, {
        command,
        projectId: requestProject(scope),
        history: chatHistory(chat.turns),
        compactedSummary: chat.compactedSummary,
        autoCompact: options.autoCompact,
      });
      const usage = reportedUsage(response);
      updateChat(chat.id, (c) => {
        // When the server summarized older messages, only the last two turns stay.
        const compacted = "compacted" in response ? response.compacted : undefined;
        const summary = compacted ? compacted.compactedSummary : c.compactedSummary;
        const turns = compacted ? c.turns.slice(-2) : c.turns;
        return {
          ...c,
          updatedAt: Date.now(),
          compactedSummary: summary,
          tokensUsed: usage?.tokensUsed ?? estimateTokens(turns, summary),
          tokenLimit: usage?.tokenLimit ?? c.tokenLimit ?? DEFAULT_TOKEN_LIMIT,
          turns: turns.map((turn) => (turn.id === turnId ? { ...turn, loading: false, response } : turn)),
        };
      });
    } catch (error) {
      updateTurn(chat.id, turnId, (turn) => ({ ...turn, loading: false, error: agentErrorMessage(error) }));
    } finally {
      setSubmitting(false);
    }
  };

  /** A new chat holding this chat's turns up to and including `turnIndex`. */
  const branchFrom = (turnIndex: number) => {
    if (!activeChat) return;
    addChat({
      ...activeChat,
      id: crypto.randomUUID(),
      title: `${activeChat.title.slice(0, 32)} (branch)`,
      updatedAt: Date.now(),
      turns: activeChat.turns
        .slice(0, turnIndex + 1)
        .map((turn) => ({ ...turn, id: crypto.randomUUID(), loading: false })),
    });
  };

  /** Removes this turn and everything after it, and puts its message back in the box to edit. */
  const editFrom = (turnIndex: number) => {
    const turn = activeChat?.turns[turnIndex];
    if (!activeChat || !turn || submitting) return;
    const kept = activeChat.turns.slice(0, turnIndex);
    updateChat(activeChat.id, (chat) => ({
      ...chat,
      turns: kept,
      tokensUsed: estimateTokens(kept, chat.compactedSummary),
      updatedAt: Date.now(),
    }));
    setDraft(turn.prompt);
  };

  /** Keeps the person's edits to a proposed plan (names, priorities, cycle) before it is applied. */
  const editPlan = (turnId: string, plan: TAiAgentPlan) => {
    if (!activeChat) return;
    updateTurn(activeChat.id, turnId, (turn) =>
      turn.response && "mode" in turn.response && turn.response.mode === "plan"
        ? { ...turn, response: { ...turn.response, plan } }
        : turn
    );
  };

  const applyPlan = async (turnId: string, plan: TAiAgentPlan) => {
    const chat = activeChat;
    if (!chat) return;
    setApplyingTurnId(turnId);
    try {
      const res = await aiService.runAgent(slug, { apply: true, plan });
      if (!("mode" in res) || res.mode !== "plan" || !res.execution) return;
      const execution = res.execution;
      updateChat(chat.id, (c) => ({
        ...c,
        projectScopeId: c.projectScopeId === ANY_PROJECT ? execution.project.id : c.projectScopeId,
        updatedAt: Date.now(),
        turns: c.turns.map((turn) => (turn.id === turnId ? { ...turn, response: res, execution } : turn)),
      }));
      if (projectId === ANY_PROJECT) setProjectId(execution.project.id);
      await Promise.allSettled([fetchProjects(slug), mutate("WORKSPACE_PROJECTS")]);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: execution.project.created ? "Project created" : "Project updated",
        message: `${execution.project.name}: ${execution.createdItems.length} work items, ${execution.createdRisks.length} risks`,
      });
    } catch (error) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not apply the plan", message: agentErrorMessage(error) });
    } finally {
      setApplyingTurnId(null);
    }
  };

  /** Shows the sample plan in place of a failed turn. */
  const showSamplePlan = (turnId: string) => {
    if (!activeChat) return;
    updateTurn(activeChat.id, turnId, (turn) => ({ ...turn, error: undefined, response: samplePlanResponse() }));
  };

  const turns = activeChat?.turns ?? [];
  const tokenLimit = activeChat?.tokenLimit ?? DEFAULT_TOKEN_LIMIT;
  const tokensUsed = activeChat?.tokensUsed ?? estimateTokens(turns, activeChat?.compactedSummary);

  return {
    chats,
    activeChat,
    turns,
    projectId,
    draft,
    setDraft,
    submitting,
    summarizing,
    applyingTurnId,
    /** The chat is close to what the agent can read at once. */
    isLong: turns.length >= 2 && tokensUsed >= tokenLimit * LONG_CHAT_RATIO,
    startChat,
    openChat,
    renameChat,
    deleteChat,
    chooseProject,
    summarize,
    send,
    branchFrom,
    editFrom,
    editPlan,
    applyPlan,
    showSamplePlan,
  };
};

export type TAgentChats = ReturnType<typeof useAgentChats>;
