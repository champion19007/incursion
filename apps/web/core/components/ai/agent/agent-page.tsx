// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { BookOpen, ChevronDown, FolderKanban, Plus, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@plane/propel/button";
import { CustomSelect } from "@plane/ui";
import { cn } from "@plane/utils";
import { LabelledControl } from "@/components/common/labelled-control";
import { useProject } from "@/hooks/store/use-project";
import { AgentTurn } from "./agent-turn";
import { ChatSwitcher } from "./chat-switcher";
import { ANY_PROJECT, formatAge } from "./chats";
import { PromptBox } from "./prompt-box";
import { useAgentChats } from "./use-agent-chats";

const SUGGESTIONS = [
  {
    icon: FolderKanban,
    title: "Set up a project",
    description: "Answer a few questions and get a project with work items and a first cycle.",
    prompt: "Help me set up a new project with options",
  },
  {
    icon: ShieldAlert,
    title: "Plan with risks and blockers",
    description: "Turn a goal into work items, the risks around them and what blocks what.",
    prompt:
      "Create a Mobile App v2 project with problems for login crash, push delay, and offline sync; add App Store and API rate limit risks; and connect which problems block or relate to each other.",
  },
  {
    icon: BookOpen,
    title: "Learn how Incursion works",
    description: "Projects, work items, cycles, risks and intake, explained simply.",
    prompt:
      "I am new to Incursion. Explain simply how Projects, Work Items, Dependencies, Risks, Cycles, and Intake work.",
  },
];

/**
 * The Agent: the person describes what they need, the agent asks about anything unclear, then
 * proposes a plan that changes nothing until they apply it.
 */
export const AgentPage = observer(function AgentPage({ slug }: { slug: string }) {
  const agent = useAgentChats(slug);
  const { workspaceProjectIds, getProjectById } = useProject();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const projects = (workspaceProjectIds ?? []).flatMap((id) => {
    const project = getProjectById(id);
    return project ? [{ id: project.id, name: project.name, identifier: project.identifier }] : [];
  });
  const projectLabel =
    agent.projectId === ANY_PROJECT
      ? "Any project"
      : (projects.find((p) => p.id === agent.projectId)?.name ?? "Project");
  const recentChats = agent.chats.filter((chat) => chat.turns.length > 0).slice(0, 4);
  const conversation = agent.turns.length > 0 || Boolean(agent.activeChat?.compactedSummary);

  const promptBox = (placeholder?: string) => (
    <PromptBox
      value={agent.draft}
      onChange={agent.setDraft}
      onSend={() => void agent.send()}
      sending={agent.submitting}
      placeholder={placeholder}
      focusOnMount
    />
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 px-5 pt-4 pb-3">
        <h1 className="text-18 font-bold">Agent</h1>
        <div className="flex flex-wrap items-end gap-3">
          <LabelledControl label="Chat">
            <ChatSwitcher
              chats={agent.chats}
              activeChat={agent.activeChat}
              projects={projects}
              onOpen={agent.openChat}
              onRename={agent.renameChat}
              onDelete={agent.deleteChat}
            />
          </LabelledControl>
          <LabelledControl label="Project">
            <CustomSelect
              value={agent.projectId}
              onChange={agent.chooseProject}
              customButton={
                <span className="flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-13 text-primary hover:bg-layer-transparent-hover">
                  <FolderKanban className="size-3.5 text-tertiary" aria-hidden="true" />
                  {projectLabel}
                  <ChevronDown className="size-3.5 text-tertiary" aria-hidden="true" />
                </span>
              }
              optionsClassName="min-w-[240px]"
            >
              <CustomSelect.Option value={ANY_PROJECT}>
                Any project (the agent picks or creates one)
              </CustomSelect.Option>
              {projects.map((project) => (
                <CustomSelect.Option key={project.id} value={project.id}>
                  {project.name} ({project.identifier})
                </CustomSelect.Option>
              ))}
            </CustomSelect>
          </LabelledControl>
          <div className="ml-auto">
            <Button variant="primary" size="lg" prependIcon={<Plus />} onClick={() => agent.startChat()}>
              New chat
            </Button>
          </div>
        </div>
      </header>

      {!conversation ? (
        <div className="flex-1 overflow-auto px-5 pb-8">
          <div className="mx-auto flex w-full max-w-[680px] flex-col gap-6 pt-10">
            <div className="space-y-1.5 text-center">
              <Sparkles className="mx-auto size-6 text-accent-primary" aria-hidden="true" />
              <h2 className="text-20 font-bold text-primary">What should I do?</h2>
              <p className="text-13 text-secondary">
                Describe a project, a goal or a problem. I&apos;ll ask about anything unclear, then show a plan. Nothing
                changes until you apply it.
              </p>
            </div>

            {promptBox("Describe what you need, for example: plan the launch of our mobile app in 6 weeks")}

            <section className="space-y-2">
              <h3 className="text-12 font-semibold text-tertiary">Or start from one of these</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {SUGGESTIONS.map(({ icon: Icon, title, description, prompt }) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => void agent.send(prompt)}
                    className="flex flex-col items-start gap-1.5 rounded-lg border border-subtle bg-layer-1 p-3 text-left transition-colors hover:border-strong hover:bg-layer-1-hover"
                  >
                    <Icon className="size-4 text-accent-primary" aria-hidden="true" />
                    <span className="text-13 font-semibold text-primary">{title}</span>
                    <span className="text-12 text-secondary">{description}</span>
                  </button>
                ))}
              </div>
            </section>

            {recentChats.length > 0 && (
              <section className="space-y-1">
                <h3 className="text-12 font-semibold text-tertiary">Recent chats</h3>
                <ul className="divide-y divide-subtle rounded-lg border border-subtle bg-layer-1">
                  {recentChats.map((chat) => (
                    <li key={chat.id}>
                      <button
                        type="button"
                        onClick={() => agent.openChat(chat)}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left text-13 text-secondary hover:text-primary"
                      >
                        <span className="truncate">{chat.title}</span>
                        <span className="ml-auto shrink-0 text-12 text-tertiary">
                          {chat.projectScopeId === ANY_PROJECT
                            ? "Any project"
                            : (projects.find((p) => p.id === chat.projectScopeId)?.name ?? "")}
                          {" · "}
                          {formatAge(chat.updatedAt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-auto px-5">
            <div className="mx-auto flex w-full max-w-[740px] flex-col gap-6 py-4">
              {agent.activeChat?.compactedSummary && (
                <div className="rounded-lg border border-subtle bg-layer-1 px-3 py-2 text-12">
                  <button
                    type="button"
                    aria-expanded={summaryOpen}
                    onClick={() => setSummaryOpen((open) => !open)}
                    className="flex w-full items-center justify-between gap-2 text-left font-medium text-secondary hover:text-primary"
                  >
                    Earlier messages (summarized)
                    <ChevronDown
                      className={cn("size-3.5 transition-transform", summaryOpen && "rotate-180")}
                      aria-hidden="true"
                    />
                  </button>
                  {summaryOpen && (
                    <p className="mt-2 border-t border-subtle pt-2 whitespace-pre-line text-tertiary">
                      {agent.activeChat.compactedSummary}
                    </p>
                  )}
                </div>
              )}
              {agent.turns.map((turn, index) => (
                <AgentTurn key={turn.id} slug={slug} turn={turn} index={index} agent={agent} />
              ))}
            </div>
          </div>

          <div className="shrink-0 px-5 pt-2 pb-4">
            <div className="mx-auto w-full max-w-[740px] space-y-2">
              {agent.isLong && (
                <div className="flex items-center justify-between gap-3 rounded-md border border-subtle bg-layer-1 px-3 py-2 text-12 text-secondary">
                  This chat is getting long. Summarize older messages so the agent keeps the important parts.
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={agent.summarizing}
                    onClick={() => void agent.summarize()}
                  >
                    {agent.summarizing ? "Summarizing…" : "Summarize"}
                  </Button>
                </div>
              )}
              {promptBox("Reply, or ask for changes…")}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
