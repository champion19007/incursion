/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { ArrowUp, BookOpen, LoaderCircle, Square, Trash2 } from "lucide-react";
import useSWR from "swr";
import { AGENT_ACTOR } from "@incursion/edge-sync";
import { AgentIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { cn } from "@incursion/utils";
import { askFirst } from "@/components/common/confirm";
import { SidebarPropertyListItem } from "@/components/common/layout/sidebar/property-list-item";
import { useMember } from "@/hooks/store/use-member";
import { useUser } from "@/hooks/store/user";
import type { AgentChat, TSavedEvent } from "./agent-chat";
import { entriesOf } from "./agent-chat";
import { ChatEntry, STATUS } from "./chat-entry";
import { SkillMenu } from "./skill-menu";
import { ITEM_TASK } from "./tasks";
import { useAgentModel } from "./use-agent-model";

/** GET /api/workspaces/:slug/work-items/:id/agent. `events` is this person's own chat; nobody else gets it. */
type TItemAgent = {
  sessions: { user_id: string; status: AgentChat["status"]; company: string }[];
  events: TSavedEvent[];
};

const panelId = (itemId: string) => `agent-${itemId}`;
const showPanel = (itemId: string) =>
  document.getElementById(panelId(itemId))?.scrollIntoView({ behavior: "smooth", block: "nearest" });

/** The agent on a work item: who has it there, this person's chat, and what they can tell it. */
export const useItemAgent = (workspaceSlug: string, itemId: string) => {
  const { data: user } = useUser();
  const path = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/work-items/${encodeURIComponent(itemId)}/agent`;
  const { data, mutate } = useSWR<TItemAgent>(
    workspaceSlug && itemId ? path : null,
    async () => {
      const response = await fetch(path, { credentials: "same-origin" });
      if (!response.ok) throw new Error("not loaded");
      return response.json();
    },
    // Asks again only while there is something to see change.
    {
      refreshInterval: (latest) =>
        latest?.sessions.some(({ user_id, status }) => user_id === user?.id && status === "working") ? 2000 : 0,
    }
  );
  const mine = data?.sessions.find(({ user_id }) => user_id === user?.id);
  const { providers, provider, model, effort } = useAgentModel(mine?.company);

  const request = async (method: "POST" | "DELETE", to = "", body?: object) => {
    const response = await fetch(`${path}${to}`, {
      method,
      credentials: "same-origin",
      ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
    }).catch(() => undefined);
    if (!response?.ok) {
      const error = (await response?.json().catch(() => undefined)) as { message?: string } | undefined;
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "The agent did not get that",
        message: error?.message ?? "Could not reach the server. Try again.",
      });
    }
    await mutate().catch(() => undefined);
    return response?.ok === true;
  };

  return {
    /** Undefined until it is known, and when it could not be loaded. */
    sessions: data?.sessions,
    events: data?.events,
    mine,
    providers,
    /** Whether this person has a key for it. */
    isReady: provider !== undefined,
    /** Starts the chat or goes on with it; with nothing to say, tries again what failed. */
    say: async (said: { message?: string; decisions?: Record<string, boolean> }) => {
      const isSent = await request("POST", "", { ...said, model: model?.id, effort });
      if (isSent) requestAnimationFrame(() => showPanel(itemId));
      return isSent;
    },
    stop: () => request("POST", "/stop"),
    remove: () => request("DELETE"),
  };
};

/** What a comment asks of the agent, or nothing if it does not mention it. */
export const askedInComment = (html: string, nameOf: (userId: string) => string | undefined) => {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const mentions = [...body.querySelectorAll("mention-component")];
  const idOf = (mention: Element) => mention.getAttribute("entity_identifier") ?? "";
  if (!mentions.some((mention) => idOf(mention) === AGENT_ACTOR)) return undefined;
  for (const mention of mentions) {
    mention.replaceWith(idOf(mention) === AGENT_ACTOR ? "" : `@${nameOf(idOf(mention)) ?? "someone"}`);
  }
  for (const block of body.querySelectorAll("p, li, br, pre, h1, h2, h3, h4, h5, h6")) block.after("\n");
  return body.textContent!.replace(/\n{2,}/g, "\n").trim();
};

const quiet = "rounded-sm text-13 text-tertiary hover:text-primary";

type TPropertyProps = {
  workspaceSlug: string;
  itemId: string;
  disabled: boolean;
};

/** The "AI agent" row under the assignees: hands the work item to the agent, or says how it stands. */
export const ItemAgentProperty = observer(function ItemAgentProperty(props: TPropertyProps) {
  const { workspaceSlug, itemId, disabled } = props;
  const { sessions, mine, providers, isReady, say } = useItemAgent(workspaceSlug, itemId);
  const { getUserDetails } = useMember();
  const [isStarting, setIsStarting] = useState(false);
  if (!sessions || !providers) return null;
  const others = sessions.filter((session) => session !== mine);
  if (!mine && disabled && others.length === 0) return null;
  const { label, icon: Icon, color } = STATUS[mine?.status ?? "done"];

  return (
    <SidebarPropertyListItem icon={AgentIcon} label="AI agent">
      {mine ? (
        <button
          type="button"
          onClick={() => showPanel(itemId)}
          className="flex h-6 items-center gap-1.5 rounded-sm px-1.5 text-13 font-medium text-primary hover:underline"
        >
          <Icon className={cn("size-3.5 shrink-0", color)} aria-hidden />
          {label}
        </button>
      ) : disabled ? null : isReady ? (
        <button
          type="button"
          disabled={isStarting}
          onClick={async () => {
            setIsStarting(true);
            await say({ message: ITEM_TASK });
            setIsStarting(false);
          }}
          className={cn(quiet, "h-6 px-1.5")}
        >
          {isStarting ? "Starting…" : "Hand it to the agent"}
        </button>
      ) : (
        <Link to={`/${workspaceSlug}/settings/account/ai/`} className={cn(quiet, "flex h-6 items-center px-1.5")}>
          Add an AI key
        </Link>
      )}
      {others.map(({ user_id, status }) => (
        <span key={user_id} className="w-full truncate px-1.5 text-12 text-tertiary">
          For {getUserDetails(user_id)?.display_name ?? "someone else"}:{" "}
          {status === "waiting" ? "needs their approval" : STATUS[status].label.toLowerCase()}
        </span>
      ))}
    </SidebarPropertyListItem>
  );
});

/** This person's chat with the agent on a work item. It is kept, and goes on without the page. */
export const ItemAgentPanel = observer(function ItemAgentPanel({
  workspaceSlug,
  itemId,
}: {
  workspaceSlug: string;
  itemId: string;
}) {
  const { events, mine, isReady, providers, say, stop, remove } = useItemAgent(workspaceSlug, itemId);
  const [reply, setReply] = useState("");
  /** Answers to some of the changes, until all of them have one. */
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [isSending, setIsSending] = useState(false);
  const entries = useMemo(() => entriesOf(events ?? []), [events]);
  if (!mine) return null;
  const isWorking = mine.status === "working";
  const settingsHref = `/${workspaceSlug}/settings/account/ai/`;

  const tell = async (said: { message?: string; decisions?: Record<string, boolean> }) => {
    if (isSending) return;
    setIsSending(true);
    if (await say(said)) {
      setReply("");
      setAnswers({});
    }
    setIsSending(false);
  };
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    const message = reply.trim();
    if (message && !isWorking) void tell({ message, decisions: answers });
  };

  return (
    <section
      id={panelId(itemId)}
      aria-label="AI agent"
      className="scroll-my-4 overflow-hidden rounded-xl border border-subtle"
    >
      <header className="flex items-center gap-2 border-b border-subtle px-4 py-2.5">
        <AgentIcon className="size-4 shrink-0 text-tertiary" aria-hidden />
        <div className="min-w-0 grow">
          <h3 className="text-14 font-medium text-primary">AI agent</h3>
          <p className="text-12 text-tertiary">
            Only you can read this chat. The agent works on if you leave, and asks before it changes anything.
          </p>
        </div>
        <button
          type="button"
          aria-label="Take the agent off this work item"
          title="Take the agent off this work item"
          onClick={async () => {
            const isSure = await askFirst({
              title: "Take the agent off this work item",
              content: "The agent stops and this chat is deleted. Changes it already made stay.",
              action: "Delete chat",
            });
            if (isSure) await remove();
          }}
          className="grid size-8 shrink-0 place-items-center rounded-md text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </header>
      <div className="flex max-h-[32rem] flex-col-reverse overflow-y-auto">
        {/* The column is turned around so that it opens at its end and stays there. */}
        <div className="flex flex-col gap-4 px-4 py-4">
          {entries.map((entry, index) => {
            const isLast = index === entries.length - 1;
            const shown =
              isLast && entry.kind === "approval" ? { ...entry, decisions: { ...entry.decisions, ...answers } } : entry;
            return (
              <ChatEntry
                // Entries are only added at the end.
                // oxlint-disable-next-line react/no-array-index-key
                key={index}
                entry={shown}
                settingsHref={settingsHref}
                onRetry={isLast && isReady ? () => void tell({}) : undefined}
                onDecide={(given) => {
                  if (entry.kind !== "approval" || isSending) return;
                  const all = { ...answers, ...given };
                  setAnswers(all);
                  if (entry.calls.every(({ id }) => id in all)) void tell({ decisions: all });
                }}
              />
            );
          })}
          {isWorking && (
            <output className="flex items-center gap-2 text-13 text-tertiary">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              Working…
            </output>
          )}
        </div>
      </div>
      {isReady || !providers ? (
        <form onSubmit={send} className="flex items-end gap-2 border-t border-subtle p-2">
          <SkillMenu
            workspaceSlug={workspaceSlug}
            message={reply}
            onMessage={setReply}
            button={
              <span
                title="Skills"
                className="grid size-8 place-items-center rounded-md text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
              >
                <BookOpen className="size-4" aria-hidden />
              </span>
            }
          />
          <textarea
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            rows={1}
            placeholder="Reply to the agent…"
            aria-label="Reply to the agent"
            className="block [field-sizing:content] max-h-40 min-h-8 w-full resize-none bg-transparent px-2 py-1.5 text-14 text-primary outline-none placeholder:text-placeholder"
          />
          <button
            type={isWorking ? "button" : "submit"}
            onClick={isWorking ? () => void stop() : undefined}
            disabled={!isWorking && (!reply.trim() || isSending)}
            aria-label={isWorking ? "Stop the agent" : "Send"}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-primary text-on-accent hover:bg-accent-primary-hover disabled:bg-layer-3 disabled:text-tertiary"
          >
            {isWorking ? <Square className="size-3 fill-current" /> : <ArrowUp className="size-4" />}
          </button>
        </form>
      ) : (
        <p className="border-t border-subtle px-4 py-3 text-13 text-secondary">
          The key this chat used is gone.{" "}
          <Link to={settingsHref} className="underline underline-offset-2 hover:text-primary">
            Add it again
          </Link>{" "}
          to go on.
        </p>
      )}
    </section>
  );
});
