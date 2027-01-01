/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { Bot, Check, CodeXml, FileText, Plane, Radar, ScanSearch, SquareTerminal, X } from "lucide-react";
import { CustomMenu } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { askFirst } from "@/components/common/confirm";
import { ExistingIssuesListModal } from "@/components/core/modals/existing-issues-list-modal";
import { useProject } from "@/hooks/store/use-project";
import { STATUS } from "./chat-entry";
import { codeTask, OUTSIDE_AGENTS, outsideTask, signalsTask } from "./tasks";
import type { TOutsideAgent } from "./tasks";
import type { Workbench } from "./workbench";

/** The chats of this browser tab: which are working, and which wait for the person. */
export const OpenChats = observer(function OpenChats({ bench }: { bench: Workbench }) {
  if (bench.chats.length === 0) return null;
  return (
    <section aria-label="Your chats" className="mt-10">
      <h2 className="text-13 font-medium text-secondary">Your chats</h2>
      <ul className="mt-2 divide-y divide-subtle rounded-xl border border-subtle bg-layer-1">
        {bench.chats.map((chat) => {
          const { label, icon: Icon, color } = STATUS[chat.status];
          return (
            // Chats have no id, and only ever move down the list.
            <li key={bench.chats.length - bench.chats.indexOf(chat)} className="flex items-center pr-2">
              <button
                type="button"
                onClick={() => bench.show(chat)}
                className="flex min-w-0 grow items-center gap-3 px-4 py-3 text-left"
              >
                <Icon className={cn("size-4 shrink-0", color)} aria-hidden />
                <span className="min-w-0 grow truncate text-14 text-primary">{chat.title}</span>
                <span className="shrink-0 text-13 text-tertiary">{label}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const question = {
                    title: "End this chat",
                    content: "The agent stops and the chat is gone.",
                    action: "End chat",
                  };
                  if (chat.status === "done" || (await askFirst(question))) bench.remove(chat);
                }}
                aria-label={`End ${chat.title}`}
                className="grid size-8 shrink-0 place-items-center rounded-md text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-12 text-tertiary">Chats end when you close or reload this browser tab.</p>
    </section>
  );
});

const ACTION =
  "text-13 font-medium whitespace-nowrap text-secondary underline decoration-subtle underline-offset-4 hover:text-primary";

/** The larger jobs, each with the one thing the person has to choose to start it. */
export const HandOver = observer(function HandOver({
  bench,
  workspaceSlug,
}: {
  bench: Workbench;
  workspaceSlug: string;
}) {
  /** Who writes the code of the work item being chosen, while one is. */
  const [coder, setCoder] = useState<"us" | TOutsideAgent | null>(null);
  const { joinedProjectIds, getProjectById, fetchStatus } = useProject();
  const projects = joinedProjectIds.flatMap((id) => getProjectById(id) ?? []);
  const withIntake = projects.filter((project) => project.inbox_view);
  const link = (to: string, label: string) => (
    <Link to={`/${workspaceSlug}/${to}`} className={ACTION}>
      {label}
    </Link>
  );

  const jobs: { title: string; about: string; icon: typeof Check; action: ReactNode }[] = [
    {
      title: "Write code",
      about: "Turns a work item into a pull request on GitHub, ready for people to review.",
      icon: CodeXml,
      action: (
        <button type="button" className={ACTION} onClick={() => setCoder("us")}>
          Choose a work item
        </button>
      ),
    },
    {
      title: "Other coding agents",
      about: "Hands a work item to GitHub Copilot or Claude Code, which open the pull request themselves.",
      icon: Bot,
      action: (
        <CustomMenu placement="bottom-end" closeOnSelect customButton={<span className={ACTION}>Choose an agent</span>}>
          {OUTSIDE_AGENTS.map((other) => (
            <CustomMenu.MenuItem key={other} onClick={() => setCoder(other)}>
              {other}
            </CustomMenu.MenuItem>
          ))}
        </CustomMenu>
      ),
    },
    {
      title: "Review code",
      about: "Checks a pull request against what its work items ask for.",
      icon: ScanSearch,
      action: link("reviews/", "Choose a pull request"),
    },
    {
      title: "Autopilot",
      about: "Fixes failing checks, answers review comments and moves a pull request to its merge.",
      icon: Plane,
      action: link("reviews/", "Choose a pull request"),
    },
    {
      title: "Signals",
      about: "Finds what people keep asking for in the requests that reach a project's intake.",
      icon: Radar,
      // Nothing until the projects are here: before that, none of them seems to have intake.
      action:
        withIntake.length > 0 ? (
          <CustomMenu
            placement="bottom-end"
            maxHeight="lg"
            closeOnSelect
            customButton={<span className={ACTION}>Choose a project</span>}
          >
            {withIntake.map((project) => (
              <CustomMenu.MenuItem
                key={project.id}
                onClick={() => bench.hand(signalsTask(`${project.name} (${project.identifier})`))}
              >
                {project.name}
              </CustomMenu.MenuItem>
            ))}
          </CustomMenu>
        ) : (
          fetchStatus && link("projects/", "Turn on intake in a project")
        ),
    },
    {
      title: "Documents",
      about: "Specs and plans next to the work. The agent reads them, and can draft one.",
      icon: FileText,
      action: link("docs/", "Open Docs"),
    },
    {
      title: "Agents on your computer",
      about: "Claude Code, Cursor, Codex and others can work with this workspace too.",
      icon: SquareTerminal,
      action: link("settings/account/api-tokens/", "Connect one"),
    },
  ];

  return (
    <section aria-label="Larger jobs" className="mt-10">
      <h2 className="text-13 font-medium text-secondary">Larger jobs</h2>
      <ul className="mt-1 divide-y divide-subtle">
        {jobs.map(({ title, about, icon: Icon, action }) => (
          <li key={title} className="flex gap-4 py-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-tertiary" strokeWidth={1.75} aria-hidden />
            <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <div className="min-w-0 grow basis-72">
                <h3 className="text-14 font-medium text-primary">{title}</h3>
                <p className="mt-0.5 text-13 leading-5 text-secondary">{about}</p>
              </div>
              {action}
            </div>
          </li>
        ))}
      </ul>
      <ExistingIssuesListModal
        workspaceSlug={workspaceSlug}
        projectId={projects[0]?.id}
        isOpen={coder !== null}
        handleClose={() => setCoder(null)}
        searchParams={{}}
        handleOnSubmit={async (items) => {
          const keys = items.map((item) => `${item.project__identifier}-${item.sequence_id}`).join(", ");
          bench.hand(coder === null || coder === "us" ? codeTask(keys) : outsideTask(keys, coder));
        }}
        workspaceLevelToggle
      />
    </section>
  );
});
