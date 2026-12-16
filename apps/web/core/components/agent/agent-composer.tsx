/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import {
  ArrowUp,
  Check,
  Box,
  ChevronDown,
  Cloud,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Sparkles,
  SquareTerminal,
} from "lucide-react";
import { CustomMenu } from "@plane/ui";
import { cn } from "@plane/utils";
import { useProject } from "@/hooks/store/use-project";

type TMode = "chat" | "code";
type TModel = { id: string; name: string; short: string };

// ponytail: a fixed list until the Pro service exists; then it should send the models it can actually run.
const PROVIDERS: { name: string; models: TModel[] }[] = [
  {
    name: "Anthropic",
    models: [
      { id: "claude-fable-5-2", name: "Claude Fable 5.2", short: "Fable 5.2" },
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", short: "Opus 5.5" },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", short: "Sonnet 5.5" },
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", short: "Haiku 5.5" },
    ],
  },
  {
    name: "OpenAI",
    models: [
      { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", short: "GPT-6.3 Astra" },
      { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", short: "GPT-6.2 Sol" },
      { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", short: "GPT-6.1 Terra" },
      { id: "gpt-6-luna", name: "GPT-6 Luna", short: "GPT-6 Luna" },
    ],
  },
  {
    name: "Google",
    models: [
      { id: "gemini-4-carbon", name: "Gemini 4 Carbon", short: "Gemini 4 Carbon" },
      { id: "gemini-4-neon", name: "Gemini 4 Neon", short: "Gemini 4 Neon" },
      { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", short: "Gemini 4 Hydrogen" },
    ],
  },
];
const ALL_MODELS = PROVIDERS.flatMap((provider) => provider.models);
/** What "Default" runs: the agent is built on Claude. */
const DEFAULT_MODEL = ALL_MODELS.find((model) => model.id === "claude-opus-5-5")!;
const EFFORTS = ["Low", "Medium", "High", "Extra high", "Max"];

const pill =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-13 font-medium whitespace-nowrap text-secondary hover:bg-layer-transparent-hover hover:text-primary";

/** A composer picker: a pill button and its menu. */
function Picker({ icon, label, children }: { icon: ReactNode; label: ReactNode; children: ReactNode }) {
  return (
    <CustomMenu
      placement="bottom-start"
      maxHeight="lg"
      closeOnSelect
      customButton={
        <span className={pill}>
          <span className="text-tertiary [&>svg]:size-3.5">{icon}</span>
          {label}
          <ChevronDown className="size-3 text-tertiary" />
        </span>
      }
    >
      {children}
    </CustomMenu>
  );
}

function MenuHeading({ children }: { children: ReactNode }) {
  return <p className="px-2 pt-2 pb-1 text-11 font-medium text-tertiary">{children}</p>;
}

/** Linear's model menu: search, Default, a submenu per provider, and an effort slider for the chosen model. */
function ModelPicker({
  modelId,
  onModel,
  effort,
  onEffort,
}: {
  modelId: string;
  onModel: (id: string) => void;
  effort: number;
  onEffort: (level: number) => void;
}) {
  const [query, setQuery] = useState("");
  const model = modelId === "default" ? DEFAULT_MODEL : (ALL_MODELS.find((m) => m.id === modelId) ?? DEFAULT_MODEL);
  const found = ALL_MODELS.filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const item = (m: TModel) => (
    <CustomMenu.MenuItem
      key={m.id}
      onClick={() => {
        onModel(m.id);
        setQuery("");
      }}
    >
      <span className="flex items-center justify-between gap-6">
        {m.name}
        {m.id === modelId && <Check className="size-3.5" />}
      </span>
    </CustomMenu.MenuItem>
  );
  return (
    <CustomMenu
      placement="bottom-start"
      maxHeight="lg"
      closeOnSelect
      optionsClassName="w-64"
      customButton={
        <span className={pill}>
          <Sparkles className="size-3.5 text-tertiary" />
          {modelId === "default" ? "Default" : model.short}
          <span className="text-tertiary">{EFFORTS[effort]}</span>
          <ChevronDown className="size-3 text-tertiary" />
        </span>
      }
    >
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // The menu closes on any click inside it; the search box and slider must not.
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        placeholder="Search models..."
        aria-label="Search models"
        className="mb-1 w-full border-b border-subtle bg-transparent px-2 py-1.5 text-13 text-primary outline-none placeholder:text-placeholder"
      />
      {query.trim() ? (
        found.length > 0 ? (
          found.map(item)
        ) : (
          <p className="px-2 py-1.5 text-13 text-tertiary">No models match.</p>
        )
      ) : (
        <>
          <CustomMenu.MenuItem onClick={() => onModel("default")}>
            <span className="flex items-center justify-between gap-6">
              <span className={cn({ "font-medium text-primary": modelId === "default" })}>Default</span>
              <span className="text-tertiary">{DEFAULT_MODEL.name}</span>
            </span>
          </CustomMenu.MenuItem>
          {PROVIDERS.map((provider) => (
            <CustomMenu.SubMenu
              key={provider.name}
              trigger={
                <span className="flex w-full items-center justify-between gap-2">
                  {provider.name}
                  {provider.models.some((m) => m.id === modelId) && <Check className="size-3.5" />}
                </span>
              }
            >
              {provider.models.map(item)}
            </CustomMenu.SubMenu>
          ))}
        </>
      )}
      <div className="mt-1 border-t border-subtle px-2 pt-2 pb-1">
        <p className="flex justify-between text-12 text-tertiary">
          {model.name}
          <span className="font-medium text-primary">{EFFORTS[effort]}</span>
        </p>
        <input
          type="range"
          min={0}
          max={EFFORTS.length - 1}
          step={1}
          value={effort}
          onChange={(event) => onEffort(Number(event.target.value))}
          onClick={(event) => event.stopPropagation()}
          aria-label="Effort"
          aria-valuetext={EFFORTS[effort]}
          className="mt-1 w-full accent-[var(--color-accent-primary,currentColor)]"
        />
      </div>
    </CustomMenu>
  );
}

/**
 * The AI agent screen, laid out like Linear's: Chat or Code, a project, and for code an environment and a model.
 * The agent itself is Incursion Pro, a separate service; this open-source app only gathers the request.
 */
export const AgentComposer = observer(function AgentComposer() {
  const { joinedProjectIds, getProjectById } = useProject();
  const projects = joinedProjectIds.map((id) => getProjectById(id)).filter((project) => project !== undefined);
  const [mode, setMode] = useState<TMode>("chat");
  const [message, setMessage] = useState("");
  const [projectId, setProjectId] = useState("");
  const [modelId, setModelId] = useState("default");
  const [effort, setEffort] = useState(2);
  const [notice, setNotice] = useState(false);
  const project = projects.find((p) => p.id === projectId);

  // ponytail: no Pro service to send to yet. When it exists, post { mode, message, projectId, modelId, effort } to it here.
  const send = () => {
    if (message.trim()) setNotice(true);
  };

  const tab = (value: TMode, icon: ReactNode, label: string) => (
    <button
      type="button"
      onClick={() => setMode(value)}
      aria-pressed={mode === value}
      className={cn(pill, { "bg-layer-transparent-selected text-primary": mode === value })}
    >
      <span className="[&>svg]:size-3.5">{icon}</span>
      {label}
    </button>
  );

  return (
    <div className="flex h-full items-center justify-center px-6">
      <div className="flex w-full max-w-3xl flex-col gap-2">
        <div className="flex items-center gap-1">
          {tab("chat", <MessageSquare />, "Chat")}
          {tab("code", <SquareTerminal />, "Code")}
          <CustomMenu
            placement="bottom-start"
            customButton={
              <span className={pill} aria-label="Agent options">
                <MoreHorizontal className="size-4" />
              </span>
            }
          >
            <MenuHeading>Cloud</MenuHeading>
            <div className="flex items-center gap-2 px-2 py-1.5 text-13 text-secondary">
              <Cloud className="size-3.5 text-tertiary" />
              Incursion Pro agent
              <span className="ml-auto rounded bg-layer-1 px-1.5 text-11 text-tertiary">Not connected</span>
            </div>
          </CustomMenu>
        </div>

        <div className="rounded-lg border border-subtle bg-surface-1 focus-within:border-strong">
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            rows={2}
            placeholder={mode === "chat" ? "Ask Incursion..." : "What would you like to build?"}
            aria-label={mode === "chat" ? "Message the agent" : "Describe what to build"}
            className="text-15 w-full resize-none bg-transparent px-4 pt-3 text-primary outline-none placeholder:text-placeholder"
          />
          <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
            {mode === "code" && (
              <>
                <Picker icon={<Cloud />} label="No environment">
                  <CustomMenu.MenuItem onClick={() => {}}>No environment</CustomMenu.MenuItem>
                  <CustomMenu.MenuItem disabled>
                    <span className="flex items-center gap-2">
                      <Plus className="size-3.5" /> New environment… <span className="text-tertiary">(Pro)</span>
                    </span>
                  </CustomMenu.MenuItem>
                </Picker>
                <ModelPicker modelId={modelId} onModel={setModelId} effort={effort} onEffort={setEffort} />
              </>
            )}
            <Picker icon={<Box />} label={project?.name ?? "Project"}>
              <CustomMenu.MenuItem onClick={() => setProjectId("")}>No project</CustomMenu.MenuItem>
              {projects.length > 0 && <MenuHeading>Projects</MenuHeading>}
              {projects.map((p) => (
                <CustomMenu.MenuItem key={p.id} onClick={() => setProjectId(p.id)}>
                  <span className={cn("flex items-center gap-2", { "font-medium text-primary": p.id === projectId })}>
                    <Box className="size-3.5 text-accent-primary" /> {p.name}
                  </span>
                </CustomMenu.MenuItem>
              ))}
            </Picker>
            <button
              type="button"
              onClick={send}
              disabled={!message.trim()}
              aria-label="Send"
              className="ml-auto grid size-8 place-items-center rounded-full border border-subtle text-secondary hover:bg-layer-1 hover:text-primary disabled:opacity-40"
            >
              <ArrowUp className="size-4" />
            </button>
          </div>
        </div>

        {notice && (
          <p role="status" className="px-1 text-13 text-tertiary">
            The agent runs in Incursion Pro, which isn&apos;t connected to this workspace yet. Your message is still
            here.
          </p>
        )}
      </div>
    </div>
  );
});
