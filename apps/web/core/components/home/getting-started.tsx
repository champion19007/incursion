/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home > Getting started: the first steps in a new workspace, one at a time, with why each is worth it.
// Each is ticked from real data where there is some (projects, work items, members) and on first use
// where there is not.

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { Check, X } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { cn } from "@incursion/utils";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useMember } from "@/hooks/store/use-member";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useIsPhone } from "@/hooks/use-is-phone";
import { startPractice } from "../tutorials/tutorial-host";

type TStep = {
  key: string;
  title: string;
  /** What it is good for, in a sentence. */
  why: string;
  /** What the button says. */
  action: string;
  done: boolean;
  href?: string;
  onClick?: () => void;
  adminOnly?: boolean;
  phoneOnly?: boolean;
};

const storageKey = (slug: string) => `qwertyqas:getting-started:${slug}`;

/** This browser's record for the workspace: the steps used once. */
const readSeen = (slug: string): string[] => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(storageKey(slug)) ?? "[]") as string[];
  } catch {
    return [];
  }
};

export const GettingStarted = observer(function GettingStarted({
  workspaceSlug,
  onHide,
}: {
  workspaceSlug: string;
  onHide: () => void;
}) {
  const [seen, setSeen] = useState(() => readSeen(workspaceSlug));
  const { joinedProjectIds, fetchProjectAnalyticsCount, getProjectAnalyticsCountById } = useProject();
  const {
    workspace: { workspaceMemberIds },
  } = useMember();
  const { toggleCreateProjectModal, toggleCreateIssueModal } = useCommandPalette();
  const { togglePowerKModal } = usePowerK();
  const { allowPermissions } = useUserPermissions();
  const isPhone = useIsPhone();
  const [chosen, setChosen] = useState<string>();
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
  const steps = (
    [
      {
        key: "project",
        title: "Create a project",
        why: "A project holds the work of one team or one goal. Everything else here lives in one.",
        action: "Create a project",
        done: (joinedProjectIds?.length ?? 0) > 0,
        onClick: () => toggleCreateProjectModal(true),
      },
      {
        key: "work-item",
        title: "Add a work item",
        why: "One thing to get done. Give it a name now; who, when and how urgent can wait.",
        action: "Add a work item",
        done: hasWorkItems,
        onClick: () => toggleCreateIssueModal(true),
      },
      {
        key: "swipe",
        title: "Swipe to get around",
        why: "Swipe left or right to change tabs or go back, and pull a sheet down to close it.",
        action: "Got it",
        done: seen.includes("swipe"),
        phoneOnly: true,
      },
      {
        key: "invite",
        title: "Invite a teammate",
        why: "Work can be assigned to them, and they see each change as it happens.",
        action: "Invite people",
        done: (workspaceMemberIds?.length ?? 0) > 1,
        href: `/${workspaceSlug}/settings/members`,
        adminOnly: true,
      },
      {
        key: "import",
        title: "Bring in your work",
        why: "From Jira, Trello, Asana or a CSV file. You see what will be added before anything is.",
        action: "Choose where from",
        done: seen.includes("import"),
        href: `/${workspaceSlug}/settings/imports`,
        adminOnly: true,
      },
      {
        key: "integrations",
        title: "Connect your tools",
        why: "With GitHub connected, pull requests move their work items along, and you can review them here.",
        action: "See what connects",
        done: seen.includes("integrations"),
        href: `/${workspaceSlug}/settings/integrations`,
        adminOnly: true,
      },
      {
        key: "notifications",
        title: "Choose your notifications",
        why: "Hear about work given to you and comments that name you, on this device or by email.",
        action: "Open notifications",
        done: seen.includes("notifications"),
        href: `/${workspaceSlug}/settings/account/notifications`,
      },
      {
        key: "practice",
        title: "Try it in a practice project",
        why: "Short lessons with sample work, so nothing you press can break anything real.",
        action: "Start practising",
        done: seen.includes("practice"),
        onClick: startPractice,
      },
      {
        key: "search",
        title: "Find anything",
        why: isPhone
          ? "Search, in the menu at the bottom of the screen, finds work, pages and people, and runs commands."
          : "Press Ctrl K anywhere to find work, pages and people, or to run a command.",
        action: "Open search",
        done: seen.includes("search"),
        onClick: () => togglePowerKModal(true),
      },
    ] as TStep[]
  ).filter((step) => (isAdmin || !step.adminOnly) && (isPhone || !step.phoneOnly));

  const doneCount = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done);
  const current = steps.find((step) => step.key === chosen) ?? next;
  const use = (step: TStep) => {
    remember(step.key);
    // On to whichever is next.
    setChosen(undefined);
    step.onClick?.();
  };

  return (
    <section className="rounded-xl border border-subtle bg-surface-1 p-4 md:p-5" aria-label="Getting started">
      <div className="flex items-center gap-3">
        <h3 className="text-14 font-semibold whitespace-nowrap text-primary">Getting started</h3>
        <span className="h-1 max-w-40 min-w-0 flex-1 overflow-hidden rounded-full bg-layer-3" aria-hidden>
          <span
            className="block h-full rounded-full bg-accent-primary transition-[width] duration-500"
            style={{ width: `${(doneCount / steps.length) * 100}%` }}
          />
        </span>
        <p className="text-12 whitespace-nowrap text-tertiary tabular-nums">
          {doneCount} of {steps.length} done
        </p>
        <button
          type="button"
          onClick={onHide}
          className="-mr-1.5 ml-auto grid size-8 shrink-0 place-items-center rounded-md text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
          aria-label="Hide getting started"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:gap-8">
        <div className="flex flex-col items-start" aria-live="polite">
          <p className="text-18 font-semibold text-primary">{current?.title ?? "You are all set up"}</p>
          <p className="mt-1.5 max-w-prose text-13 leading-5 text-secondary">
            {current?.why ?? "Come back to any step here, or hide this. You can show it again with Customize."}
          </p>
          {current ? (
            current.href ? (
              <Link
                href={current.href}
                onClick={() => use(current)}
                className={cn(getButtonStyling("primary", "xl"), "mt-4 max-md:w-full")}
              >
                {current.action}
              </Link>
            ) : (
              <Button size="xl" className="mt-4 max-md:w-full" onClick={() => use(current)}>
                {current.action}
              </Button>
            )
          ) : (
            <Button variant="secondary" size="xl" className="mt-4 max-md:w-full" onClick={onHide}>
              Hide this
            </Button>
          )}
        </div>
        <ol className="grid content-start gap-x-3 md:grid-cols-2">
          {steps.map((step) => {
            const isCurrent = step === current;
            return (
              <li key={step.key}>
                <button
                  type="button"
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => setChosen(step.key)}
                  className={cn(
                    "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-13 transition-colors max-md:min-h-11",
                    isCurrent ? "bg-layer-transparent-active" : "hover:bg-layer-transparent-hover"
                  )}
                >
                  <span
                    className={cn(
                      "grid size-4.5 shrink-0 place-items-center rounded-full border transition-colors",
                      step.done ? "border-transparent bg-accent-primary text-on-accent" : "border-strong"
                    )}
                  >
                    {step.done && <Check className="size-3" strokeWidth={3} aria-hidden />}
                  </span>
                  <span className={step.done ? "text-tertiary" : "text-primary"}>
                    {step.title}
                    {step.done && <span className="sr-only">, done</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
});
