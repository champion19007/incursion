/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home > Getting started: the first steps in a new workspace, each ticked from real data where
// there is some (projects, work items, members) and on first use where there is not.

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { Check, X } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { cn } from "@plane/utils";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useMember } from "@/hooks/store/use-member";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { startPractice } from "../tutorials/tutorial-host";

type TStep = { key: string; title: string; done: boolean; href?: string; onClick?: () => void; adminOnly?: boolean };

const storageKey = (slug: string) => `qwertyqas:getting-started:${slug}`;

/** This browser's record for the workspace: steps used once, and whether the list was hidden. */
const readSeen = (slug: string): string[] => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(storageKey(slug)) ?? "[]") as string[];
  } catch {
    return [];
  }
};

export const GettingStarted = observer(function GettingStarted({ workspaceSlug }: { workspaceSlug: string }) {
  const [seen, setSeen] = useState(() => readSeen(workspaceSlug));
  const { joinedProjectIds, fetchProjectAnalyticsCount, getProjectAnalyticsCountById } = useProject();
  const {
    workspace: { workspaceMemberIds },
  } = useMember();
  const { toggleCreateProjectModal, toggleCreateIssueModal } = useCommandPalette();
  const { togglePowerKModal } = usePowerK();
  const { allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);

  useSWR(workspaceSlug ? `GETTING_STARTED_COUNTS_${workspaceSlug}` : null, () =>
    fetchProjectAnalyticsCount(workspaceSlug)
  );

  const remember = (key: string) => {
    const next = [...new Set([...seen, key])];
    setSeen(next);
    try {
      globalThis.localStorage?.setItem(storageKey(workspaceSlug), JSON.stringify(next));
    } catch {
      // Storage blocked: remembered for this visit only.
    }
  };

  const hasWorkItems = (joinedProjectIds ?? []).some((id) => (getProjectAnalyticsCountById(id)?.total_issues ?? 0) > 0);
  const steps: TStep[] = [
    {
      key: "project",
      title: "Create a project",
      done: (joinedProjectIds?.length ?? 0) > 0,
      onClick: () => toggleCreateProjectModal(true),
    },
    { key: "work-item", title: "Add a work item", done: hasWorkItems, onClick: () => toggleCreateIssueModal(true) },
    {
      key: "invite",
      title: "Invite a teammate",
      done: (workspaceMemberIds?.length ?? 0) > 1,
      href: `/${workspaceSlug}/settings/members`,
      adminOnly: true,
    },
    {
      key: "import",
      title: "Bring in work from Jira, Trello, Asana or a CSV",
      done: seen.includes("import"),
      href: `/${workspaceSlug}/settings/imports`,
      adminOnly: true,
    },
    {
      key: "integrations",
      title: "Connect GitHub, Slack or a webhook",
      done: seen.includes("integrations"),
      href: `/${workspaceSlug}/settings/integrations`,
      adminOnly: true,
    },
    {
      key: "practice",
      title: "Learn by doing in a practice project",
      done: seen.includes("practice"),
      onClick: startPractice,
    },
    {
      key: "search",
      title: "Find anything with Ctrl K",
      done: seen.includes("search"),
      onClick: () => togglePowerKModal(true),
    },
  ].filter((step) => isAdmin || !step.adminOnly);

  const doneCount = steps.filter((step) => step.done).length;
  if (seen.includes("hidden") || doneCount === steps.length) return null;

  return (
    <section
      className="rounded-[12px] border border-subtle bg-card px-4 py-3.5 shadow-card"
      aria-label="Getting started"
    >
      <div className="mb-2 flex items-center gap-3">
        <h3 className="font-heading text-16 font-semibold whitespace-nowrap text-primary">Getting started</h3>
        <p className="text-12 whitespace-nowrap text-tertiary">
          {doneCount} of {steps.length} done
        </p>
        <div className="h-1 max-w-40 min-w-0 flex-1 overflow-hidden rounded-full bg-layer-3">
          <div
            className="h-full rounded-full bg-accent-primary transition-[width] duration-500"
            style={{ width: `${(doneCount / steps.length) * 100}%` }}
          />
        </div>
        <button
          type="button"
          onClick={() => remember("hidden")}
          className="ml-auto grid size-6 flex-shrink-0 place-items-center rounded text-tertiary hover:bg-layer-transparent-hover"
          aria-label="Hide getting started"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <ul className="grid gap-x-2 gap-y-0.5 sm:grid-cols-2 xl:grid-cols-3">
        {steps.map((step) => {
          const content = (
            <>
              <span
                className={cn(
                  "grid size-4 flex-shrink-0 place-items-center rounded-full border transition-colors",
                  step.done ? "border-transparent bg-accent-primary text-on-color" : "border-strong"
                )}
              >
                {step.done && <Check className="size-2.5" strokeWidth={3} />}
              </span>
              <span className={cn("text-13", step.done ? "text-tertiary line-through" : "text-primary")}>
                {step.title}
              </span>
            </>
          );
          const className =
            "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-layer-transparent-hover";
          const use = () => {
            remember(step.key);
            step.onClick?.();
          };
          return (
            <li key={step.key}>
              {step.href ? (
                <Link href={step.href} onClick={use} className={className}>
                  {content}
                </Link>
              ) : (
                <button type="button" onClick={use} className={className}>
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
});
