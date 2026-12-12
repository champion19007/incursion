/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import {
  ArrowUp,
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
type TEffort = "low" | "medium" | "high" | "max";

const MODELS = [
  { id: "default", name: "Default", short: "Default" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", short: "Fable 5.2" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", short: "Opus 5.5" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", short: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", short: "Haiku 5.5" },
];
const EFFORTS: TEffort[] = ["low", "medium", "high", "max"];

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
  const [effort, setEffort] = useState<TEffort>("high");
  const [notice, setNotice] = useState(false);
  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[0];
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
                <CustomMenu
                  placement="bottom-start"
                  maxHeight="lg"
                  customButton={
                    <span className={pill}>
                      <Sparkles className="size-3.5 text-tertiary" />
                      {model.short}
                      {model.id !== "default" && <span className="text-tertiary capitalize">{effort}</span>}
                      <ChevronDown className="size-3 text-tertiary" />
                    </span>
                  }
                >
                  {MODELS.map((m) => (
                    <CustomMenu.MenuItem key={m.id} onClick={() => setModelId(m.id)}>
                      <span className={cn({ "font-medium text-primary": m.id === modelId })}>{m.name}</span>
                    </CustomMenu.MenuItem>
                  ))}
                  <MenuHeading>Effort</MenuHeading>
                  <div className="flex gap-1 px-2 pb-2">
                    {EFFORTS.map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setEffort(level)}
                        aria-pressed={effort === level}
                        className={cn("flex-1 rounded px-2 py-1 text-12 text-secondary capitalize hover:bg-layer-1", {
                          "bg-layer-1 font-medium text-primary": effort === level,
                        })}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </CustomMenu>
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
