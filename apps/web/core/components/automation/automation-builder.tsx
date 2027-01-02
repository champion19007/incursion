// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { BookOpen, ChevronDown, GitBranch, Play, Zap, type LucideIcon } from "lucide-react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@incursion/propel/button";
import { CustomSelect } from "@incursion/ui";
import { agileTextarea } from "@/components/agile/primitives";
import { SkillMenu } from "@/components/agent/skill-menu";
import { useAgentModel } from "@/components/agent/use-agent-model";
import { SETTINGS_CARD } from "@/components/settings/section";
import { toUtcSchedule, WEEKDAYS, type TEvery, type TLoopDraft } from "./loop-templates";
import { actionFor, ACTIONS, conditionFor, CONDITIONS, describeRule, TRIGGERS } from "./rule-text";

const INPUT =
  "h-9 rounded-md border border-subtle bg-surface-1 px-3 text-13 text-primary outline-none placeholder:text-placeholder focus:border-accent-strong";

const minuteOf = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

type TPickProps = { label: string; value: string; options: Record<string, string>; onChange: (value: string) => void };

const Pick = ({ label, value, options, onChange }: TPickProps) => (
  <CustomSelect
    value={value}
    onChange={onChange}
    label={
      <>
        <span className="sr-only">{label}: </span>
        {options[value]}
      </>
    }
    buttonClassName="h-9 min-w-36 rounded-md border border-subtle bg-surface-1 text-13"
    maxHeight="lg"
    input
  >
    {Object.entries(options).map(([key, text]) => (
      <CustomSelect.Option key={key} value={key}>
        {text}
      </CustomSelect.Option>
    ))}
  </CustomSelect>
);

type TStepProps = { icon: LucideIcon; word: string; last?: boolean; children: React.ReactNode };

/** One step of the rule, joined to the next by a line. */
const Step = ({ icon: Icon, word, last, children }: TStepProps) => (
  <li className="flex gap-4">
    <span className="flex flex-col items-center">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-subtle text-accent-primary">
        <Icon className="size-4" aria-hidden />
      </span>
      {!last && <span className="w-px grow bg-layer-3" />}
    </span>
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pb-6">
      <span className="w-12 text-13 font-semibold text-primary">{word}</span>
      {children}
    </div>
  </li>
);

type Props = {
  me: string;
  /** Saves the rule; false means it was not saved, so the form stays open. */
  onCreate: (draft: TLoopDraft) => Promise<boolean>;
  onClose: () => void;
};

/** Builds one rule: when it runs, if a work item matches, then what happens to it. */
export function AutomationBuilder({ me, onCreate, onClose }: Props) {
  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState("schedule");
  const [every, setEvery] = useState<TEvery>("day");
  const [weekday, setWeekday] = useState(1);
  const [time, setTime] = useState("09:00");
  const [condition, setCondition] = useState("overdue");
  const [staleDays, setStaleDays] = useState(14);
  const [action, setAction] = useState("comment");
  const [comment, setComment] = useState("");
  const [task, setTask] = useState("");
  const [saving, setSaving] = useState(false);
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { providers, provider, model, effort } = useAgentModel();
  const isAgent = action === "agent";

  const draft: TLoopDraft = {
    name: name.trim(),
    trigger: triggerType === "schedule" ? toUtcSchedule(every, minuteOf(time), weekday) : { event: triggerType },
    conditions: conditionFor(condition, staleDays),
    actions: actionFor(action, (isAgent ? task : comment).trim(), me, { model: model?.id, effort }),
  };
  // A scheduled automation with no condition would touch every work item; the server refuses it too.
  const needsCondition = triggerType === "schedule" && condition === "none";
  const isIncomplete = (action === "comment" && !comment.trim()) || (isAgent && (!task.trim() || !model));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name || needsCondition || isIncomplete) return;
    setSaving(true);
    const saved = await onCreate(draft);
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <form onSubmit={(e) => void save(e)} aria-label="New automation" className={`mt-6 ${SETTINGS_CARD}`}>
      <div className="p-5 pb-0">
        <input
          data-inline-input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name this automation, e.g. Friday check of overdue work"
          aria-label="Name"
          className="mb-5 w-full bg-transparent text-16 font-semibold text-primary outline-none placeholder:font-medium placeholder:text-placeholder"
        />
        <ol>
          <Step icon={Zap} word="When">
            <Pick label="When" value={triggerType} options={TRIGGERS} onChange={setTriggerType} />
            {triggerType === "schedule" && (
              <>
                <Pick
                  label="How often"
                  value={every}
                  options={{ day: "Every day", week: "Every week" }}
                  onChange={(value) => setEvery(value as TEvery)}
                />
                {every === "week" && (
                  <Pick
                    label="Day of the week"
                    value={String(weekday)}
                    options={Object.fromEntries(WEEKDAYS.entries())}
                    onChange={(value) => setWeekday(Number(value))}
                  />
                )}
                <input
                  aria-label="Time"
                  type="time"
                  required
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className={INPUT}
                />
              </>
            )}
          </Step>
          <Step icon={GitBranch} word="If">
            <Pick label="If" value={condition} options={CONDITIONS} onChange={setCondition} />
            {condition === "stale" && (
              <label className="flex items-center gap-2 text-13 text-secondary">
                <input
                  aria-label="Days without an update"
                  type="number"
                  min={1}
                  max={365}
                  value={staleDays}
                  onChange={(e) => setStaleDays(Math.max(1, Number(e.target.value) || 1))}
                  className={`${INPUT} w-20`}
                />
                days
              </label>
            )}
            {needsCondition && (
              <p role="alert" className="w-full text-12 text-danger-primary">
                A scheduled automation needs a condition, or it would change every work item.
              </p>
            )}
          </Step>
          <Step icon={Play} word="Then" last>
            <Pick label="Then" value={action} options={ACTIONS} onChange={setAction} />
            {action === "comment" && (
              <input
                aria-label="Comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="What the comment says"
                className={`${INPUT} min-w-48 flex-1`}
              />
            )}
            {isAgent && (
              <div className="flex w-full flex-col items-start gap-2">
                <textarea
                  aria-label="What the agent should do"
                  rows={3}
                  maxLength={8000}
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  placeholder="What the agent should do, e.g. Check whether we already have this, and propose a priority and labels."
                  className={agileTextarea}
                />
                <SkillMenu
                  workspaceSlug={slug}
                  message={task}
                  onMessage={setTask}
                  button={
                    <span className="flex h-7 items-center gap-1.5 rounded-md border border-subtle px-2 text-12 text-secondary hover:bg-layer-1-hover">
                      <BookOpen className="size-3.5 text-tertiary" aria-hidden />
                      Skills
                      <ChevronDown className="size-3 text-tertiary" aria-hidden />
                    </span>
                  }
                />
                {model && provider && (
                  <p className="text-12 leading-5 text-secondary">
                    Runs as you with {model.name}, on your {provider.name} key. All your automations together start it
                    at most 25 times a day. You are notified when it has an answer, and it asks you before it changes
                    anything.
                  </p>
                )}
                {providers && !model && (
                  <p role="alert" className="text-12 leading-5 text-danger-primary">
                    The agent runs on your own AI key, and you have none yet.{" "}
                    <Link href={`/${slug}/agent/`} className="underline underline-offset-2">
                      Add a key
                    </Link>
                  </p>
                )}
              </div>
            )}
          </Step>
        </ol>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <p className="min-w-0 flex-1 basis-64 text-12 text-tertiary">{describeRule(draft, me)}</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={saving}
            disabled={saving || !draft.name || needsCondition || isIncomplete}
          >
            Add automation
          </Button>
        </div>
      </div>
    </form>
  );
}
