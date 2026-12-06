// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { useState } from "react";
import { Check, MessageCircleQuestion } from "lucide-react";
import { Button } from "@plane/propel/button";
import { cn } from "@plane/utils";
import type { TAiAgentClarifyQuestion } from "@/edge/session";
import { AgentProse } from "./agent-prose";

/** Starting choices: the first option for a pick-one question, the first two for a multi-select. */
const defaultSelections = (questions: TAiAgentClarifyQuestion[]) =>
  Object.fromEntries(
    questions.map((q) => [q.id, q.options.slice(0, q.allowMultiple ? 2 : 1).map((option) => option.label)])
  );

/** The agent's questions before it builds a plan. Once answered, the card shows the answer and locks. */
export function ClarifyCard({
  summary,
  reply,
  questions,
  submittedAnswer,
  onAnswer,
}: {
  summary: string;
  reply: string;
  questions: TAiAgentClarifyQuestion[];
  submittedAnswer?: string;
  onAnswer: (answer: string) => void;
}) {
  const [selections, setSelections] = useState<Record<string, string[]>>(() => defaultSelections(questions));
  const [note, setNote] = useState("");
  const answered = Boolean(submittedAnswer);

  const toggle = (question: TAiAgentClarifyQuestion, label: string) => {
    if (answered) return;
    setSelections((prev) => {
      const current = prev[question.id] ?? [];
      if (!question.allowMultiple) return { ...prev, [question.id]: [label] };
      const next = current.includes(label) ? current.filter((item) => item !== label) : [...current, label];
      return { ...prev, [question.id]: next };
    });
  };

  const submit = () => {
    const chosen = questions.flatMap((q) => selections[q.id] ?? []);
    const parts = [`Selected options: ${chosen.join(", ")}`];
    if (note.trim()) parts.push(`Additional requirements: ${note.trim()}`);
    onAnswer(parts.join(". "));
  };

  return (
    <div className="space-y-4 rounded-lg border border-subtle bg-layer-1 p-4 text-13">
      <div className="flex items-start gap-2">
        <MessageCircleQuestion className="mt-0.5 size-4 shrink-0 text-accent-primary" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-primary">{summary}</p>
          <AgentProse content={reply} />
        </div>
      </div>

      {questions.map((question) => {
        const picked = selections[question.id] ?? [];
        return (
          <fieldset key={question.id} className="space-y-2">
            <legend className="flex w-full items-center justify-between gap-2 text-12 font-semibold text-primary">
              {question.question}
              <span className="font-normal text-tertiary">{question.allowMultiple ? "Choose any" : "Choose one"}</span>
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {question.options.map((option) => {
                const active = picked.includes(option.label);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    disabled={answered}
                    onClick={() => toggle(question, option.label)}
                    className={cn(
                      "flex flex-col items-start rounded-md border px-3 py-2 text-left transition-colors",
                      active
                        ? "border-accent-strong bg-accent-subtle text-primary"
                        : "border-subtle bg-surface-1 text-secondary hover:border-strong hover:text-primary",
                      answered && "cursor-default"
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2 text-12 font-medium">
                      {option.label}
                      {active && <Check className="size-3.5 shrink-0 text-accent-primary" aria-hidden="true" />}
                    </span>
                    {option.description && <span className="mt-0.5 text-11 text-tertiary">{option.description}</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      {answered ? (
        <p className="border-t border-subtle pt-3 text-12 text-tertiary">You answered: {submittedAnswer}</p>
      ) : (
        <div className="flex flex-col gap-2 border-t border-subtle pt-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything else? A project name, a deadline… (optional)"
            aria-label="Extra details for the plan"
            className="h-8 flex-1 rounded-md border border-subtle bg-surface-1 px-2.5 text-12 text-primary outline-none focus:border-accent-strong"
          />
          <Button type="button" variant="primary" size="base" onClick={submit}>
            Build the plan
          </Button>
        </div>
      )}
    </div>
  );
}
