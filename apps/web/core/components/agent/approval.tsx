/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { Check, X } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { cn } from "@incursion/utils";
import { useLabel } from "@/hooks/store/use-label";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import type { TCall, TEntry } from "./agent-chat";

/** "create_work_item" as "Create work item". */
export const toolTitle = (name: string) => {
  const words = name.replaceAll("_", " ");
  return words[0]!.toUpperCase() + words.slice(1);
};

type TApproval = TEntry & { kind: "approval" };
type TFileChange = { path: string; content?: string; old_text?: string; new_text?: string; delete?: boolean };

const isFileChanges = (name: string, value: unknown): value is TFileChange[] =>
  name === "changes" && Array.isArray(value) && value.every((one) => typeof one?.path === "string");

/**
 * Changes to files, as lines taken out and lines put in. Reads each change exactly as the server does
 * (applyChanges in apps/edge/src/agent/code.ts), so that what is shown is what will happen.
 */
function FileChanges({ changes }: { changes: TFileChange[] }) {
  const lines = (text: unknown, sign: "+" | "-") =>
    typeof text === "string" && (
      <span
        className={cn(
          "block w-fit min-w-full px-3 py-1 whitespace-pre",
          sign === "+" ? "bg-success-subtle" : "bg-danger-subtle"
        )}
      >
        {text
          .split("\n")
          .map((line) => `${sign} ${line}`)
          .join("\n")}
      </span>
    );
  return (
    <ul className="space-y-3">
      {changes.map((change, index) => (
        // The list never changes, and one file may be in it twice.
        // oxlint-disable-next-line react/no-array-index-key
        <li key={index} className="overflow-hidden rounded-lg border border-subtle">
          <p className="font-mono border-b border-subtle bg-layer-2 px-3 py-1.5 text-12 break-all text-secondary">
            {change.path}
            {change.delete === true ? " (deleted)" : typeof change.content === "string" ? " (whole file)" : ""}
          </p>
          {change.delete !== true && (
            <code className="font-mono block max-h-80 overflow-auto text-12 leading-5 text-primary">
              {typeof change.content !== "string" && lines(change.old_text, "-")}
              {lines(typeof change.content === "string" ? change.content : change.new_text, "+")}
            </code>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The changes the agent wants to make, in full, so that nothing is approved unseen. */
export const Approval = observer(function Approval({
  entry,
  onDecide,
}: {
  entry: TApproval;
  onDecide: (answers: Record<string, boolean>) => void;
}) {
  const { getProjectById } = useProject();
  const { getStateById } = useProjectState();
  const { getUserDetails } = useMember();
  const { getLabelById } = useLabel();
  // The agent writes ids; people should read names. An id not loaded here is shown as it is.
  const readable = (value: unknown): string => {
    if (Array.isArray(value)) return value.map(readable).join(", ") || "none";
    if (value === null || value === "") return "none";
    if (typeof value !== "string") return JSON.stringify(value);
    return (
      getProjectById(value)?.name ??
      getStateById(value)?.name ??
      getUserDetails(value)?.display_name ??
      getLabelById(value)?.name ??
      value
    );
  };
  const open = entry.calls.filter((call) => !(call.id in entry.decisions));

  const change = (call: TCall) => {
    const decision = entry.decisions[call.id];
    const fields = typeof call.input === "object" && call.input !== null ? Object.entries(call.input) : [];
    return (
      <li key={call.id} className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-14 font-medium text-primary">{toolTitle(call.name)}</p>
          {decision !== undefined && (
            <span className="flex items-center gap-1 text-13 text-tertiary">
              {decision ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
              {decision ? "Approved" : "Declined"}
            </span>
          )}
        </div>
        {call.name === "create_coding_task" && (
          <p className="mt-1 text-13 text-secondary">
            Opens a GitHub issue. Everyone who can see the repository can read it.
          </p>
        )}
        <dl className="mt-2 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-13">
          {fields.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className={cn("text-tertiary", isFileChanges(name, value) && "col-span-2")}>
                {toolTitle(name.replace(/_ids?$/, ""))}
              </dt>
              {isFileChanges(name, value) ? (
                <dd className="col-span-2 min-w-0">
                  <FileChanges changes={value} />
                </dd>
              ) : (
                <dd className="max-h-60 overflow-y-auto break-words whitespace-pre-wrap text-primary">
                  {readable(value)}
                </dd>
              )}
            </div>
          ))}
        </dl>
        {decision === undefined && (
          <div className="mt-3 flex gap-2">
            <Button size="lg" onClick={() => onDecide({ [call.id]: true })}>
              Approve
            </Button>
            <Button size="lg" variant="secondary" onClick={() => onDecide({ [call.id]: false })}>
              Decline
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <section aria-label="Changes to approve" className="rounded-xl border border-subtle bg-layer-1">
      {entry.calls.length > 1 && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2.5">
          <p className="text-13 text-secondary">{entry.calls.length} changes to approve</p>
          {open.length > 1 && (
            <Button size="lg" onClick={() => onDecide(Object.fromEntries(open.map((call) => [call.id, true])))}>
              Approve all
            </Button>
          )}
        </header>
      )}
      <ul className="divide-y divide-subtle">{entry.calls.map(change)}</ul>
    </section>
  );
});
