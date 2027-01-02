/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { Link } from "react-router";
import { Check, CircleAlert, CircleHelp, LoaderCircle, Search } from "lucide-react";
import { Button } from "@incursion/propel/button";
import type { AgentChat, TEntry } from "./agent-chat";
import { Approval, toolTitle } from "./approval";

export const STATUS: Record<AgentChat["status"], { label: string; icon: typeof Check; color: string }> = {
  working: { label: "Working", icon: LoaderCircle, color: "animate-spin text-tertiary" },
  waiting: { label: "Needs your approval", icon: CircleHelp, color: "text-warning-secondary" },
  failed: { label: "Stopped by a problem", icon: CircleAlert, color: "text-danger-secondary" },
  done: { label: "Finished", icon: Check, color: "text-tertiary" },
};

type Props = {
  entry: TEntry;
  onDecide: (answers: Record<string, boolean>) => void;
  /** Only for the last entry: an older problem is past. */
  onRetry?: () => void;
  settingsHref: string;
};

/** One thing said or done in a chat with the agent. */
export const ChatEntry = observer(function ChatEntry({ entry, onDecide, onRetry, settingsHref }: Props) {
  switch (entry.kind) {
    case "you":
      return (
        <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-layer-1 px-4 py-2.5 text-14 leading-6 break-words whitespace-pre-wrap text-primary">
          {entry.text}
        </p>
      );
    case "agent":
      return entry.html === undefined ? (
        <p className="text-14 leading-6 break-words whitespace-pre-wrap text-primary">{entry.text}</p>
      ) : (
        // The server made this from Markdown with raw HTML escaped (apps/edge/src/agent/run.ts).
        // oxlint-disable-next-line react/no-danger
        <div className="agent-answer" dangerouslySetInnerHTML={{ __html: entry.html }} />
      );
    case "looked": {
      const Icon = entry.tools.every((name) => /^(list|get)_/.test(name)) ? Search : Check;
      return (
        <p className="flex items-start gap-2 text-13 leading-5 text-tertiary">
          <Icon className="mt-[3px] size-3.5 shrink-0" aria-hidden />
          {[...new Set(entry.tools)].map(toolTitle).join(", ")}
        </p>
      );
    }
    case "failed":
      return (
        <p className="flex items-start gap-2 text-13 leading-5 text-secondary">
          <CircleAlert className="mt-[3px] size-3.5 shrink-0 text-danger-secondary" aria-hidden />
          <span className="min-w-0 break-words">
            {toolTitle(entry.tool)} failed: {entry.message}
          </span>
        </p>
      );
    case "approval":
      return <Approval entry={entry} onDecide={onDecide} />;
    case "error":
      return (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-13 text-secondary">
          <span className="flex min-w-0 items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger-secondary" aria-hidden />
            <span className="min-w-0 break-words">{entry.message}</span>
          </span>
          {onRetry && (
            <span className="flex gap-2">
              <Button variant="secondary" size="lg" onClick={onRetry}>
                Try again
              </Button>
              {entry.code === "ai_key_refused" && (
                <Link to={settingsHref} className="self-center underline underline-offset-2 hover:text-primary">
                  Check your key
                </Link>
              )}
            </span>
          )}
        </div>
      );
  }
});
