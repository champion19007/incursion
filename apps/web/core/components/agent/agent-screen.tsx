/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import { Link, useParams } from "react-router";
import { ArrowUp, BookOpen, Box, Check, ChevronDown, ChevronLeft, LoaderCircle, Square } from "lucide-react";
import { AgentIcon } from "@incursion/propel/icons";
import { Button } from "@incursion/propel/button";
import { CustomMenu } from "@incursion/ui";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import type { TAiProvider, TEffort } from "./agent-chat";
import { AiKeys } from "./ai-keys";
import { ChatEntry } from "./chat-entry";
import { HandOver, OpenChats } from "./hand-over";
import { SkillMenu } from "./skill-menu";
import { useAgentModel } from "./use-agent-model";
import { workbenchFor } from "./workbench";

const EFFORTS: Record<TEffort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};
const SUGGESTIONS = [
  "What is overdue, and who has it?",
  "What should I work on next?",
  "Where does each project stand this week?",
];

const pill =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-13 font-medium whitespace-nowrap text-secondary hover:bg-layer-transparent-hover hover:text-primary";

function MenuHeading({ children }: { children: ReactNode }) {
  return <p className="px-1 pt-2 pb-1 text-11 font-medium text-tertiary">{children}</p>;
}

type TModelPickerProps = {
  providers: TAiProvider[];
  /** The company the chat is with already: its history cannot go to another one. */
  lockedTo?: string;
  modelId: string;
  onModel: (id: string) => void;
  effort: TEffort;
  onEffort: (effort: TEffort) => void;
  settingsHref: string;
};

/** The models this person has a key for, and how hard the chosen one should think. */
function ModelPicker({ providers, lockedTo, modelId, onModel, effort, onEffort, settingsHref }: TModelPickerProps) {
  const model = providers.flatMap((provider) => provider.models).find((one) => one.id === modelId);
  if (!model) return null;
  const offered = providers.filter(
    (provider) => provider.hint && provider.models.length > 0 && (!lockedTo || provider.id === lockedTo)
  );
  return (
    <CustomMenu
      placement="top-start"
      maxHeight="lg"
      closeOnSelect
      optionsClassName="w-64"
      customButton={
        <span className={pill}>
          <AgentIcon className="size-3.5 text-tertiary" aria-hidden />
          {model.name}
          <span className="text-tertiary max-sm:hidden">{EFFORTS[effort]}</span>
          <ChevronDown className="size-3 text-tertiary" aria-hidden />
        </span>
      }
    >
      <div className="mb-1 border-b border-subtle px-1 pt-1 pb-3">
        <label className="flex justify-between text-12 text-tertiary" htmlFor="agent-effort">
          Effort
          <span className="font-medium text-primary">{EFFORTS[effort]}</span>
        </label>
        <input
          id="agent-effort"
          type="range"
          min={0}
          max={model.efforts.length - 1}
          step={1}
          value={model.efforts.indexOf(effort)}
          onChange={(event) => onEffort(model.efforts[Number(event.target.value)]!)}
          // The menu closes on any click inside it; the slider must not.
          onClick={(event) => event.stopPropagation()}
          aria-valuetext={EFFORTS[effort]}
          className="mt-1 w-full accent-[var(--bg-accent-primary)]"
        />
      </div>
      {offered.map((provider) => (
        <div key={provider.id}>
          <MenuHeading>{provider.name}</MenuHeading>
          {provider.models.map((one) => (
            <CustomMenu.MenuItem key={one.id} onClick={() => onModel(one.id)}>
              <span className="flex items-center justify-between gap-6">
                {one.name}
                {one.id === modelId && <Check className="size-3.5" aria-label="Chosen" />}
              </span>
            </CustomMenu.MenuItem>
          ))}
        </div>
      ))}
      <p className="mt-1 border-t border-subtle px-1 pt-2 pb-1 text-12 text-tertiary">
        {lockedTo && providers.filter((provider) => provider.hint && provider.models.length > 0).length > 1 ? (
          "Start a new chat to use another company's models."
        ) : (
          <Link to={settingsHref} className="underline underline-offset-2 hover:text-primary">
            Manage keys
          </Link>
        )}
      </p>
    </CustomMenu>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-5 py-8 md:py-14">{children}</div>
    </div>
  );
}

/**
 * The AI agent, on the person's own key: it answers from the workspace and proposes changes, which are
 * made only once approved. The work happens in apps/edge/src/agent.
 */
export const AgentScreen = observer(function AgentScreen() {
  const { workspaceSlug = "" } = useParams();
  const { data: user } = useUser();
  const { joinedProjectIds, getProjectById } = useProject();
  const [message, setMessage] = useState("");
  const [projectId, setProjectId] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const bench = workbenchFor(workspaceSlug, user?.id ?? "");
  const { open: chat, task } = bench;
  const { providers, error, mutate, provider, model, effort, setModel, setEffort } = useAgentModel(chat?.company);
  const settingsHref = `/${workspaceSlug}/settings/account/ai/`;
  const projects = joinedProjectIds.flatMap((id) => getProjectById(id) ?? []);
  const project = projects.find((one) => one.id === projectId);

  const options = {
    model: model?.id ?? "",
    effort,
    project: project ? `${project.name} (${project.identifier})` : "",
  };
  const start = (title: string, text: string) => provider && bench.add(title, provider.id).send(text, options);

  // Work handed over from another page starts as soon as there are keys for it.
  const needsGitHub = task?.code === true && !providers?.find(({ id }) => id === "github")?.hint;
  const canStart = task !== null && provider !== undefined && providers !== undefined && !needsGitHub;
  useEffect(() => {
    if (!canStart || !bench.task) return;
    const { title, message: text } = bench.task;
    bench.hand(null);
    start(title, text);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once for each task, with the choices of that moment
  }, [canStart, bench]);

  // Follows the answer as it grows.
  const last = chat?.entries.at(-1);
  const size = last?.kind === "agent" ? last.text.length : chat?.entries.length;
  useEffect(() => {
    if (size) end.current?.scrollIntoView({ block: "end" });
  }, [chat, size]);

  if (error)
    return (
      <div className="grid h-full place-items-center p-6 text-13 text-secondary">
        <p role="alert">
          Could not load the agent.{" "}
          <button type="button" className="underline" onClick={() => void mutate()}>
            Try again
          </button>
        </p>
      </div>
    );
  if (!providers) return null;
  if (task && needsGitHub)
    return (
      <Page>
        <h1 className="text-24 font-semibold text-primary">Connect GitHub to start</h1>
        <p className="mt-2 mb-6 text-14 leading-6 text-secondary">
          “{task.title}” needs to read code. It works as you, with your own token.
        </p>
        <AiKeys only="github" />
        <Button variant="secondary" size="lg" className="mt-5" onClick={() => bench.hand(null)}>
          Not now
        </Button>
      </Page>
    );
  const send = (text: string) => {
    const said = text.trim();
    if (!said || chat?.running) return;
    if (chat) chat.send(said, options);
    else start(said.split("\n")[0]!, said);
    setMessage("");
  };

  const composer = provider && model && (
    <div className="rounded-xl border border-subtle bg-layer-1 focus-within:border-strong">
      <textarea
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send(message);
          }
        }}
        rows={2}
        placeholder={chat ? "Reply…" : "Ask about your work, or describe what to create…"}
        aria-label="Message the agent"
        className="block [field-sizing:content] max-h-48 w-full resize-none bg-transparent px-4 pt-3 text-14 text-primary outline-none placeholder:text-placeholder"
      />
      <div className="flex flex-wrap items-center gap-1 p-2">
        <ModelPicker
          providers={providers}
          lockedTo={chat?.company}
          modelId={model.id}
          onModel={setModel}
          effort={effort}
          onEffort={setEffort}
          settingsHref={settingsHref}
        />
        <CustomMenu
          placement="top-start"
          maxHeight="lg"
          closeOnSelect
          customButton={
            <span className={pill}>
              <Box className="size-3.5 text-tertiary" aria-hidden />
              {project?.name ?? "All projects"}
              <ChevronDown className="size-3 text-tertiary" aria-hidden />
            </span>
          }
        >
          <CustomMenu.MenuItem onClick={() => setProjectId("")}>All projects</CustomMenu.MenuItem>
          {projects.map((one) => (
            <CustomMenu.MenuItem key={one.id} onClick={() => setProjectId(one.id)}>
              <span className="flex items-center justify-between gap-6">
                {one.name}
                {one.id === projectId && <Check className="size-3.5" aria-label="Chosen" />}
              </span>
            </CustomMenu.MenuItem>
          ))}
        </CustomMenu>
        <SkillMenu
          workspaceSlug={workspaceSlug}
          message={message}
          onMessage={setMessage}
          button={
            <span className={pill}>
              <BookOpen className="size-3.5 text-tertiary" aria-hidden />
              Skills
              <ChevronDown className="size-3 text-tertiary" aria-hidden />
            </span>
          }
        />
        <button
          type="button"
          onClick={() => (chat?.running ? chat.stop() : send(message))}
          disabled={!chat?.running && !message.trim()}
          aria-label={chat?.running ? "Stop" : "Send"}
          className="ml-auto grid size-8 place-items-center rounded-full bg-accent-primary text-on-accent hover:bg-accent-primary-hover disabled:bg-layer-3 disabled:text-tertiary"
        >
          {chat?.running ? <Square className="size-3 fill-current" /> : <ArrowUp className="size-4" />}
        </button>
      </div>
    </div>
  );

  if (!chat)
    return (
      <Page>
        {composer ? (
          <>
            <h1 className="text-24 font-semibold text-primary">AI agent</h1>
            <p className="mt-1.5 mb-6 text-14 text-secondary">
              Hand work to the agent and carry on. It asks you before it changes anything.
            </p>
            {composer}
            <ul className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((text) => (
                <li key={text}>
                  <button
                    type="button"
                    onClick={() => send(text)}
                    className="rounded-lg border border-subtle px-3 py-1.5 text-left text-13 text-secondary hover:border-strong hover:text-primary"
                  >
                    {text}
                  </button>
                </li>
              ))}
            </ul>
            <OpenChats bench={bench} />
          </>
        ) : (
          <>
            <h1 className="text-24 font-semibold text-primary">
              {task ? `Add an AI key to start “${task.title}”` : "Bring your own AI key"}
            </h1>
            <p className="mt-2 mb-6 text-14 leading-6 text-secondary">
              The agent runs on your own account with any of these companies. It asks you before it changes anything.
            </p>
            <AiKeys only="ai" />
          </>
        )}
        <HandOver bench={bench} workspaceSlug={workspaceSlug} />
      </Page>
    );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-subtle px-3">
        <button type="button" onClick={() => bench.show(null)} className={pill}>
          <ChevronLeft className="size-4" aria-hidden />
          AI agent
        </button>
        <span className="h-4 w-px shrink-0 bg-layer-3" aria-hidden />
        <h1 className="ml-1 truncate text-14 font-medium text-primary">{chat.title}</h1>
      </header>
      <div className="min-h-0 grow overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-6">
          {chat.entries.map((entry, index) => (
            // Entries are only added at the end, or removed there.
            <ChatEntry
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              entry={entry}
              settingsHref={settingsHref}
              onDecide={(answers) => entry.kind === "approval" && chat.decide(entry, answers, options)}
              onRetry={index === chat.entries.length - 1 ? () => chat.retry(options) : undefined}
            />
          ))}
          {chat.running && last?.kind !== "agent" && (
            <output className="flex items-center gap-2 text-13 text-tertiary">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              Working…
            </output>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl shrink-0 px-5 pb-4">
        {composer || (
          <p className="text-13 text-secondary">
            The key this chat used is gone.{" "}
            <Link to={settingsHref} className="underline underline-offset-2 hover:text-primary">
              Add it again
            </Link>{" "}
            to go on.
          </p>
        )}
      </div>
    </div>
  );
});
