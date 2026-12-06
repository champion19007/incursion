// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import Link from "next/link";
import { ArrowRight, GitBranch, Loader2, Pencil } from "lucide-react";
import { Button } from "@plane/propel/button";
import type { TAiAgentResponse } from "@/edge/session";
import { AgentProse } from "./agent-prose";
import type { TAgentTurn } from "./chats";
import { ClarifyCard } from "./clarify-card";
import { PlanCard } from "./plan-card";
import type { TAgentChats } from "./use-agent-chats";

type TGuide = Extract<TAiAgentResponse, { mode: "guide" }>;

/** An explanation of how something works, with links to the pages it mentions and follow-up questions. */
function GuideCard({ slug, guide, onAsk }: { slug: string; guide: TGuide; onAsk: (text: string) => void }) {
  return (
    <div className="space-y-3 rounded-lg border border-subtle bg-layer-1 p-4 text-13">
      <p className="font-semibold text-primary">{guide.summary}</p>
      <AgentProse content={guide.reply} />
      {guide.highlights.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {guide.highlights.map((highlight) => (
            <div key={highlight.title} className="rounded-md border border-subtle bg-surface-1 p-3">
              <p className="font-medium text-primary">{highlight.title}</p>
              <p className="mt-0.5 text-12 text-secondary">{highlight.detail}</p>
              {highlight.path && (
                <Link
                  href={`/${slug}${highlight.path}`}
                  className="mt-1.5 inline-flex items-center gap-1 text-12 font-medium text-accent-primary hover:underline"
                >
                  Open
                  <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
      {guide.suggestedCommands.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {guide.suggestedCommands.map((command) => (
            <button
              key={command}
              type="button"
              onClick={() => onAsk(command)}
              className="rounded-full border border-subtle bg-surface-1 px-3 py-1 text-12 text-secondary hover:border-strong hover:text-primary"
            >
              {command}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** What the agent said back, by kind of answer. */
function AgentReply({ slug, turn, agent }: { slug: string; turn: TAgentTurn; agent: TAgentChats }) {
  const res = turn.response;
  if (turn.loading) {
    return (
      <p className="flex items-center gap-2 text-13 text-tertiary">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        Thinking…
      </p>
    );
  }
  if (turn.error) {
    return (
      <div className="space-y-2 rounded-lg border border-subtle bg-layer-1 p-4 text-13">
        <p className="text-secondary">{turn.error}</p>
        <button
          type="button"
          onClick={() => agent.showSamplePlan(turn.id)}
          className="text-12 font-medium text-accent-primary hover:underline"
        >
          Show a sample plan instead
        </button>
      </div>
    );
  }
  if (!res || !("mode" in res)) return null;

  switch (res.mode) {
    case "plan":
      return (
        <PlanCard
          slug={slug}
          summary={res.summary}
          stepsExplained={res.stepsExplained}
          plan={res.plan}
          execution={turn.execution}
          applying={agent.applyingTurnId === turn.id}
          onChange={(plan) => agent.editPlan(turn.id, plan)}
          onApply={(plan) => void agent.applyPlan(turn.id, plan)}
        />
      );
    case "clarify":
      return (
        <ClarifyCard
          summary={res.summary}
          reply={res.reply}
          questions={res.questions}
          submittedAnswer={turn.clarifySubmittedAnswer}
          onAnswer={(answer) => void agent.send(answer, { answersTurnId: turn.id })}
        />
      );
    case "guide":
      return <GuideCard slug={slug} guide={res} onAsk={(text) => void agent.send(text)} />;
    case "refusal":
      return <AgentProse content={res.reply} className="rounded-lg border border-subtle bg-layer-1 px-4 py-3" />;
    case "compact_required":
      return (
        <div className="space-y-3 rounded-lg border border-warning-strong bg-layer-1 p-4 text-13">
          <p className="font-semibold text-primary">{res.summary}</p>
          <AgentProse content={res.reply} />
          <Button
            type="button"
            variant="primary"
            size="base"
            disabled={agent.submitting}
            onClick={() => void agent.send(turn.prompt, { autoCompact: true })}
          >
            Summarize older messages and retry
          </Button>
        </div>
      );
  }
}

/** One exchange: the person's message (with Edit and Branch on hover), then the agent's reply. */
export function AgentTurn({
  slug,
  turn,
  index,
  agent,
}: {
  slug: string;
  turn: TAgentTurn;
  index: number;
  agent: TAgentChats;
}) {
  return (
    <div className="space-y-3">
      <div className="group flex flex-col items-end gap-1">
        <div className="max-w-[85%] rounded-lg bg-layer-2 px-3.5 py-2 text-13 whitespace-pre-wrap text-primary">
          {turn.prompt}
        </div>
        {!turn.loading && (
          <div className="flex items-center gap-3 pr-1 text-11 text-tertiary opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => agent.editFrom(index)}
              className="inline-flex items-center gap-1 hover:text-primary"
            >
              <Pencil className="size-3" aria-hidden="true" />
              Edit and resend
            </button>
            <button
              type="button"
              onClick={() => agent.branchFrom(index)}
              className="inline-flex items-center gap-1 hover:text-primary"
            >
              <GitBranch className="size-3" aria-hidden="true" />
              Branch from here
            </button>
          </div>
        )}
      </div>
      <AgentReply slug={slug} turn={turn} agent={agent} />
    </div>
  );
}
